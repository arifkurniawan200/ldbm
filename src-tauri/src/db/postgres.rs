use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc,
};
use std::time::Instant;

use async_trait::async_trait;
use tauri::ipc::Channel;
use tokio::sync::Mutex;
use tokio_postgres::{types::Type, Client, NoTls};

use super::{
    CellValue, ColumnMeta, ConnectionConfig, DatabaseEngine, DbError, ExplainNode, ExplainReport,
    ForeignKeyRelation, IndexMeta, QueryChunk, ServerInfo, TableMeta,
};

pub struct PostgresEngine {
    conn_str: String,
    use_ssl: bool,
    client: Mutex<Option<Arc<Client>>>,
}

fn offset_to_line_col(sql: &str, char_pos_1based: u32) -> (usize, usize) {
    let target = char_pos_1based.saturating_sub(1) as usize;
    let mut line = 1usize;
    let mut col = 1usize;
    for (idx, ch) in sql.chars().enumerate() {
        if idx >= target {
            break;
        }
        if ch == '\n' {
            line += 1;
            col = 1;
        } else {
            col += 1;
        }
    }
    (line, col)
}

fn format_pg_error(err: &tokio_postgres::Error, sql: &str) -> String {
    if let Some(db) = err.as_db_error() {
        let mut parts = vec![format!("[{}] {}", db.code().code(), db.message())];
        if let Some(tokio_postgres::error::ErrorPosition::Original(pos)) = db.position() {
            let (line, col) = offset_to_line_col(sql, *pos);
            parts.push(format!("Location: Line {}, Col {}", line, col));
        }
        if let Some(detail) = db.detail() {
            parts.push(format!("Detail: {}", detail));
        }
        if let Some(hint) = db.hint() {
            parts.push(format!("Hint: {}", hint));
        }
        return parts.join("\n");
    }
    err.to_string()
}

impl PostgresEngine {
    pub fn new(config: &ConnectionConfig) -> Self {
        let host = config.host.as_deref().unwrap_or("localhost");
        let port = config.port.unwrap_or(5432);
        let user = config.username.as_deref().unwrap_or("postgres");
        let pass = config.password.as_deref().unwrap_or("");
        let use_ssl = config.ssl_mode.as_deref() == Some("require");
        let conn_str = format!(
            "host={} port={} user={} password={} dbname={}",
            host, port, user, pass, config.database
        );
        Self {
            conn_str,
            use_ssl,
            client: Mutex::new(None),
        }
    }

    async fn get_client(&self) -> Result<Arc<Client>, DbError> {
        let mut guard = self.client.lock().await;
        if let Some(c) = guard.as_ref() {
            if !c.is_closed() {
                return Ok(Arc::clone(c));
            }
        }

        let arc_client = if self.use_ssl {
            let mut root_store = rustls::RootCertStore::empty();
            root_store.extend(webpki_roots::TLS_SERVER_ROOTS.iter().cloned());
            let tls_config = rustls::ClientConfig::builder()
                .with_root_certificates(root_store)
                .with_no_client_auth();
            let connector = tokio_postgres_rustls::MakeRustlsConnect::new(tls_config);
            let (client, connection) = tokio_postgres::connect(&self.conn_str, connector)
                .await
                .map_err(|e| DbError::Connection(e.to_string()))?;
            tokio::spawn(async move {
                let _ = connection.await;
            });
            Arc::new(client)
        } else {
            let (client, connection) = tokio_postgres::connect(&self.conn_str, NoTls)
                .await
                .map_err(|e| DbError::Connection(e.to_string()))?;
            tokio::spawn(async move {
                let _ = connection.await;
            });
            Arc::new(client)
        };

        *guard = Some(Arc::clone(&arc_client));
        Ok(arc_client)
    }
}

#[async_trait]
impl DatabaseEngine for PostgresEngine {
    async fn test_connection(&self) -> Result<ServerInfo, DbError> {
        let start = Instant::now();
        let client = self.get_client().await?;
        let row = client
            .query_one("SELECT version()", &[])
            .await
            .map_err(|e| DbError::Query(e.to_string()))?;
        let version: String = row.get(0);
        Ok(ServerInfo {
            version,
            latency_ms: start.elapsed().as_millis() as u64,
        })
    }

    async fn list_schemas(&self) -> Result<Vec<String>, DbError> {
        let client = self.get_client().await?;
        let rows = client
            .query(
                "SELECT schema_name FROM information_schema.schemata
                 WHERE schema_name NOT LIKE 'pg_%' AND schema_name <> 'information_schema'
                 ORDER BY schema_name",
                &[],
            )
            .await
            .map_err(|e| DbError::Query(e.to_string()))?;
        Ok(rows.into_iter().map(|r| r.get(0)).collect())
    }

    async fn list_tables(&self, schema: &str) -> Result<Vec<TableMeta>, DbError> {
        let client = self.get_client().await?;
        let rows = client
            .query(
                "SELECT table_name, table_type FROM information_schema.tables
                 WHERE table_schema = $1
                 ORDER BY table_type, table_name",
                &[&schema],
            )
            .await
            .map_err(|e| DbError::Query(e.to_string()))?;

        Ok(rows
            .into_iter()
            .map(|r| TableMeta {
                name: r.get(0),
                table_type: r.get(1),
                estimated_rows: None,
            })
            .collect())
    }

    async fn get_table_columns(&self, schema: &str, table: &str) -> Result<Vec<ColumnMeta>, DbError> {
        let client = self.get_client().await?;
        let rows = client
            .query(
                "SELECT c.column_name, c.data_type, c.is_nullable = 'YES',
                        EXISTS (
                            SELECT 1 FROM information_schema.table_constraints tc
                            JOIN information_schema.key_column_usage kcu
                              ON tc.constraint_name = kcu.constraint_name
                             AND tc.table_schema = kcu.table_schema
                            WHERE tc.constraint_type = 'PRIMARY KEY'
                              AND tc.table_schema = c.table_schema
                              AND tc.table_name = c.table_name
                              AND kcu.column_name = c.column_name
                        ) as is_pk
                 FROM information_schema.columns c
                 WHERE c.table_schema = $1 AND c.table_name = $2
                 ORDER BY c.ordinal_position",
                &[&schema, &table],
            )
            .await
            .map_err(|e| DbError::Query(e.to_string()))?;

        Ok(rows
            .into_iter()
            .map(|r| ColumnMeta {
                name: r.get(0),
                data_type: r.get(1),
                nullable: r.get(2),
                is_primary_key: r.get(3),
            })
            .collect())
    }

    async fn list_indexes(&self, schema: &str, table: &str) -> Result<Vec<IndexMeta>, DbError> {
        let client = self.get_client().await?;
        let rows = client
            .query(
                "SELECT ic.relname AS index_name,
                        ix.indisunique,
                        ix.indisprimary,
                        am.amname AS index_type,
                        COALESCE(string_agg(a.attname, ', ' ORDER BY k.ord), '') AS columns
                 FROM pg_index ix
                 JOIN pg_class tc ON tc.oid = ix.indrelid
                 JOIN pg_namespace ns ON ns.oid = tc.relnamespace
                 JOIN pg_class ic ON ic.oid = ix.indexrelid
                 JOIN pg_am am ON am.oid = ic.relam
                 LEFT JOIN LATERAL unnest(ix.indkey) WITH ORDINALITY AS k(attnum, ord) ON true
                 LEFT JOIN pg_attribute a ON a.attrelid = tc.oid AND a.attnum = k.attnum
                 WHERE ns.nspname = $1 AND tc.relname = $2
                 GROUP BY ic.relname, ix.indisunique, ix.indisprimary, am.amname
                 ORDER BY ix.indisprimary DESC, ic.relname",
                &[&schema, &table],
            )
            .await
            .map_err(|e| DbError::Query(e.to_string()))?;

        Ok(rows
            .into_iter()
            .map(|r| IndexMeta {
                name: r.get(0),
                is_unique: r.get(1),
                is_primary: r.get(2),
                index_type: r.get::<_, String>(3).to_uppercase(),
                columns: r.get(4),
            })
            .collect())
    }

    async fn get_table_ddl(&self, schema: &str, table: &str) -> Result<String, DbError> {
        let cols = self.get_table_columns(schema, table).await?;
        let client = self.get_client().await?;

        let mut lines: Vec<String> = cols
            .iter()
            .map(|c| {
                let null_str = if c.nullable { "" } else { " NOT NULL" };
                format!("  \"{}\" {}{}", c.name, c.data_type, null_str)
            })
            .collect();

        let pks: Vec<String> = cols
            .iter()
            .filter(|c| c.is_primary_key)
            .map(|c| format!("\"{}\"", c.name))
            .collect();
        if !pks.is_empty() {
            lines.push(format!("  PRIMARY KEY ({})", pks.join(", ")));
        }

        let fk_rows = client
            .query(
                "SELECT pg_get_constraintdef(c.oid, true)
                 FROM pg_constraint c
                 JOIN pg_class t ON t.oid = c.conrelid
                 JOIN pg_namespace n ON n.oid = t.relnamespace
                 WHERE n.nspname = $1 AND t.relname = $2 AND c.contype = 'f'",
                &[&schema, &table],
            )
            .await
            .map_err(|e| DbError::Query(e.to_string()))?;
        for r in fk_rows {
            let def: String = r.get(0);
            lines.push(format!("  {}", def));
        }

        let mut ddl = format!(
            "CREATE TABLE \"{}\".\"{}\" (\n{}\n);",
            schema,
            table,
            lines.join(",\n")
        );

        let idx_rows = client
            .query(
                "SELECT indexdef FROM pg_indexes
                 WHERE schemaname = $1 AND tablename = $2
                   AND indexname NOT IN (
                     SELECT c.conname FROM pg_constraint c
                     JOIN pg_class t ON t.oid = c.conrelid
                     JOIN pg_namespace n ON n.oid = t.relnamespace
                     WHERE n.nspname = $1 AND t.relname = $2 AND c.contype IN ('p', 'u')
                   )",
                &[&schema, &table],
            )
            .await
            .map_err(|e| DbError::Query(e.to_string()))?;

        for r in idx_rows {
            let def: String = r.get(0);
            ddl.push_str(&format!("\n\n{};", def.trim_end_matches(';')));
        }

        Ok(ddl)
    }

    async fn get_schema_relations(&self, schema: &str) -> Result<Vec<ForeignKeyRelation>, DbError> {
        let client = self.get_client().await?;
        let rows = client
            .query(
                "SELECT tc.table_name AS from_table,
                        kcu.column_name AS from_column,
                        ccu.table_name AS to_table,
                        ccu.column_name AS to_column
                 FROM information_schema.table_constraints AS tc
                 JOIN information_schema.key_column_usage AS kcu
                   ON tc.constraint_name = kcu.constraint_name
                  AND tc.table_schema = kcu.table_schema
                 JOIN information_schema.constraint_column_usage AS ccu
                   ON ccu.constraint_name = tc.constraint_name
                  AND ccu.table_schema = tc.table_schema
                 WHERE tc.constraint_type = 'FOREIGN KEY'
                   AND tc.table_schema = $1",
                &[&schema],
            )
            .await
            .map_err(|e| DbError::Query(e.to_string()))?;

        Ok(rows
            .into_iter()
            .map(|r| ForeignKeyRelation {
                from_table: r.get(0),
                from_column: r.get(1),
                to_table: r.get(2),
                to_column: r.get(3),
            })
            .collect())
    }

    async fn explain_query(&self, sql: &str) -> Result<ExplainReport, DbError> {
        let client = self.get_client().await?;
        let trimmed = sql.trim().trim_end_matches(';');
        let explain_analyze = format!("EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) {}", trimmed);
        let row = match client.query_one(&explain_analyze, &[]).await {
            Ok(r) => r,
            Err(_) => {
                let explain_only = format!("EXPLAIN (FORMAT JSON) {}", trimmed);
                client
                    .query_one(&explain_only, &[])
                    .await
                    .map_err(|e| DbError::Query(format_pg_error(&e, &explain_only)))?
            }
        };

        let raw_json: serde_json::Value = row.get(0);
        let raw_output = serde_json::to_string_pretty(&raw_json).unwrap_or_default();
        let mut suggestions = Vec::new();
        let mut counter = 0usize;

        fn parse_pg_plan(
            plan: &serde_json::Value,
            counter: &mut usize,
            suggestions: &mut Vec<String>,
        ) -> ExplainNode {
            *counter += 1;
            let node_type = plan
                .get("Node Type")
                .and_then(|v| v.as_str())
                .unwrap_or("Plan")
                .to_string();
            let relation = plan
                .get("Relation Name")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string());
            let cost = plan.get("Total Cost").and_then(|v| v.as_f64());
            let actual_time_ms = plan.get("Actual Total Time").and_then(|v| v.as_f64());
            let rows = plan
                .get("Actual Rows")
                .or_else(|| plan.get("Plan Rows"))
                .and_then(|v| v.as_i64());
            let filter = plan
                .get("Filter")
                .and_then(|v| v.as_str())
                .map(|f| format!("Filter: {}", f))
                .unwrap_or_default();

            let is_seq_scan = node_type == "Seq Scan";
            if is_seq_scan {
                if let Some(rel) = &relation {
                    let row_note = rows.map(|r| format!(" ({} rows)", r)).unwrap_or_default();
                    let suffix = if filter.is_empty() {
                        ".".to_string()
                    } else {
                        format!(" for {}", filter)
                    };
                    suggestions.push(format!(
                        "Seq Scan on '{}'{} — consider adding an index{}",
                        rel, row_note, suffix
                    ));
                }
            }

            let children = plan
                .get("Plans")
                .and_then(|v| v.as_array())
                .map(|arr| {
                    arr.iter()
                        .map(|child| parse_pg_plan(child, counter, suggestions))
                        .collect()
                })
                .unwrap_or_default();

            ExplainNode {
                id: format!("pg-{}", *counter),
                node_type,
                relation,
                detail: filter,
                cost,
                actual_time_ms,
                rows,
                is_seq_scan,
                children,
            }
        }

        let nodes = raw_json
            .as_array()
            .and_then(|arr| arr.first())
            .and_then(|first| first.get("Plan"))
            .map(|plan| vec![parse_pg_plan(plan, &mut counter, &mut suggestions)])
            .unwrap_or_default();

        Ok(ExplainReport {
            dialect: "postgres".into(),
            nodes,
            suggestions,
            raw_output,
        })
    }

    async fn execute_query_stream(
        &self,
        sql: &str,
        limit: usize,
        cancel_flag: Arc<AtomicBool>,
        channel: Channel<QueryChunk>,
    ) -> Result<(), DbError> {
        let start = Instant::now();
        let client = self.get_client().await?;
        let stmt = client
            .prepare(sql)
            .await
            .map_err(|e| DbError::Query(format_pg_error(&e, sql)))?;

        if stmt.columns().is_empty() {
            let affected = client
                .execute(&stmt, &[])
                .await
                .map_err(|e| DbError::Query(format_pg_error(&e, sql)))?;
            let _ = channel.send(QueryChunk::Done {
                row_count: 0,
                affected_rows: Some(affected),
                elapsed_ms: start.elapsed().as_millis() as u64,
            });
            return Ok(());
        }

        let columns: Vec<ColumnMeta> = stmt
            .columns()
            .iter()
            .map(|c| ColumnMeta {
                name: c.name().to_string(),
                data_type: c.type_().name().to_string(),
                nullable: true,
                is_primary_key: false,
            })
            .collect();

        let _ = channel.send(QueryChunk::Columns {
            columns: columns.clone(),
        });

        let rows = client
            .query(&stmt, &[])
            .await
            .map_err(|e| DbError::Query(format_pg_error(&e, sql)))?;

        let mut batch = Vec::with_capacity(256);
        let mut total_rows = 0usize;

        for row in rows.into_iter().take(limit) {
            if cancel_flag.load(Ordering::Relaxed) {
                return Err(DbError::Cancelled);
            }
            let mut cells = Vec::with_capacity(columns.len());
            for (i, col) in stmt.columns().iter().enumerate() {
                let val = match *col.type_() {
                    Type::BOOL => row
                        .try_get::<_, Option<bool>>(i)
                        .ok()
                        .flatten()
                        .map(CellValue::Bool)
                        .unwrap_or(CellValue::Null),
                    Type::INT2 => row
                        .try_get::<_, Option<i16>>(i)
                        .ok()
                        .flatten()
                        .map(|v| CellValue::Int(v as i64))
                        .unwrap_or(CellValue::Null),
                    Type::INT4 => row
                        .try_get::<_, Option<i32>>(i)
                        .ok()
                        .flatten()
                        .map(|v| CellValue::Int(v as i64))
                        .unwrap_or(CellValue::Null),
                    Type::INT8 => row
                        .try_get::<_, Option<i64>>(i)
                        .ok()
                        .flatten()
                        .map(CellValue::Int)
                        .unwrap_or(CellValue::Null),
                    Type::OID => row
                        .try_get::<_, Option<u32>>(i)
                        .ok()
                        .flatten()
                        .map(|v| CellValue::Int(v as i64))
                        .unwrap_or(CellValue::Null),
                    Type::FLOAT4 => row
                        .try_get::<_, Option<f32>>(i)
                        .ok()
                        .flatten()
                        .map(|v| CellValue::Float(v as f64))
                        .unwrap_or(CellValue::Null),
                    Type::FLOAT8 => row
                        .try_get::<_, Option<f64>>(i)
                        .ok()
                        .flatten()
                        .map(CellValue::Float)
                        .unwrap_or(CellValue::Null),
                    Type::NUMERIC => row
                        .try_get::<_, Option<rust_decimal::Decimal>>(i)
                        .ok()
                        .flatten()
                        .map(|d| CellValue::Text(d.to_string()))
                        .unwrap_or(CellValue::Null),
                    Type::UUID => row
                        .try_get::<_, Option<uuid::Uuid>>(i)
                        .ok()
                        .flatten()
                        .map(|u| CellValue::Text(u.to_string()))
                        .unwrap_or(CellValue::Null),
                    Type::DATE => row
                        .try_get::<_, Option<chrono::NaiveDate>>(i)
                        .ok()
                        .flatten()
                        .map(|d| CellValue::Text(d.to_string()))
                        .unwrap_or(CellValue::Null),
                    Type::TIME => row
                        .try_get::<_, Option<chrono::NaiveTime>>(i)
                        .ok()
                        .flatten()
                        .map(|t| CellValue::Text(t.format("%H:%M:%S%.f").to_string()))
                        .unwrap_or(CellValue::Null),
                    Type::TIMESTAMP => row
                        .try_get::<_, Option<chrono::NaiveDateTime>>(i)
                        .ok()
                        .flatten()
                        .map(|dt| CellValue::Text(dt.format("%Y-%m-%d %H:%M:%S%.f").to_string()))
                        .unwrap_or(CellValue::Null),
                    Type::TIMESTAMPTZ => row
                        .try_get::<_, Option<chrono::DateTime<chrono::Utc>>>(i)
                        .ok()
                        .flatten()
                        .map(|dt| CellValue::Text(dt.to_rfc3339()))
                        .unwrap_or(CellValue::Null),
                    Type::JSON | Type::JSONB => row
                        .try_get::<_, Option<serde_json::Value>>(i)
                        .ok()
                        .flatten()
                        .map(|j| CellValue::Text(j.to_string()))
                        .unwrap_or(CellValue::Null),
                    Type::INET => row
                        .try_get::<_, Option<std::net::IpAddr>>(i)
                        .ok()
                        .flatten()
                        .map(|ip| CellValue::Text(ip.to_string()))
                        .unwrap_or(CellValue::Null),
                    Type::BYTEA => row
                        .try_get::<_, Option<Vec<u8>>>(i)
                        .ok()
                        .flatten()
                        .map(|b| CellValue::Bytes(format!("<{} bytes>", b.len())))
                        .unwrap_or(CellValue::Null),
                    Type::TEXT_ARRAY | Type::VARCHAR_ARRAY => row
                        .try_get::<_, Option<Vec<Option<String>>>>(i)
                        .ok()
                        .flatten()
                        .map(|arr| CellValue::Text(serde_json::to_string(&arr).unwrap_or_default()))
                        .unwrap_or(CellValue::Null),
                    Type::INT4_ARRAY => row
                        .try_get::<_, Option<Vec<Option<i32>>>>(i)
                        .ok()
                        .flatten()
                        .map(|arr| CellValue::Text(serde_json::to_string(&arr).unwrap_or_default()))
                        .unwrap_or(CellValue::Null),
                    Type::INT8_ARRAY => row
                        .try_get::<_, Option<Vec<Option<i64>>>>(i)
                        .ok()
                        .flatten()
                        .map(|arr| CellValue::Text(serde_json::to_string(&arr).unwrap_or_default()))
                        .unwrap_or(CellValue::Null),
                    _ => row
                        .try_get::<_, Option<String>>(i)
                        .ok()
                        .flatten()
                        .map(CellValue::Text)
                        .unwrap_or(CellValue::Null),
                };
                cells.push(val);
            }
            batch.push(cells);
            total_rows += 1;

            if batch.len() >= 250 {
                let _ = channel.send(QueryChunk::Rows {
                    rows: std::mem::take(&mut batch),
                });
            }
        }

        if !batch.is_empty() {
            let _ = channel.send(QueryChunk::Rows { rows: batch });
        }

        let _ = channel.send(QueryChunk::Done {
            row_count: total_rows,
            affected_rows: None,
            elapsed_ms: start.elapsed().as_millis() as u64,
        });

        Ok(())
    }
}
