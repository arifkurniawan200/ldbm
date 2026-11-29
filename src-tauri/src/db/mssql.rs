use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc,
};
use std::time::Instant;

use async_trait::async_trait;
use futures_util::TryStreamExt;
use tauri::ipc::Channel;
use tiberius::{AuthMethod, Client, ColumnData, Config, EncryptionLevel, QueryItem};
use tokio::net::TcpStream;
use tokio_util::compat::{Compat, TokioAsyncWriteCompatExt};

use super::{
    CellValue, ColumnMeta, ConnectionConfig, DatabaseEngine, DbError, ExplainNode, ExplainReport,
    ForeignKeyRelation, IndexMeta, QueryChunk, ServerInfo, TableMeta,
};

pub struct MssqlEngine {
    host: String,
    port: u16,
    database: String,
    username: String,
    password: String,
    use_ssl: bool,
}

impl MssqlEngine {
    pub fn new(config: &ConnectionConfig) -> Self {
        Self {
            host: config.host.as_deref().unwrap_or("localhost").to_string(),
            port: config.port.unwrap_or(1433),
            database: config.database.clone(),
            username: config.username.as_deref().unwrap_or("sa").to_string(),
            password: config.password.as_deref().unwrap_or("").to_string(),
            use_ssl: config.ssl_mode.as_deref() == Some("require"),
        }
    }

    async fn connect(&self) -> Result<Client<Compat<TcpStream>>, DbError> {
        let mut cfg = Config::new();
        cfg.host(&self.host);
        cfg.port(self.port);
        if !self.database.is_empty() {
            cfg.database(&self.database);
        }
        cfg.authentication(AuthMethod::sql_server(&self.username, &self.password));
        if self.use_ssl {
            cfg.encryption(EncryptionLevel::Required);
        } else {
            cfg.encryption(EncryptionLevel::NotSupported);
            cfg.trust_cert();
        }

        let tcp = TcpStream::connect(cfg.get_addr())
            .await
            .map_err(|e| DbError::Connection(e.to_string()))?;
        tcp.set_nodelay(true)
            .map_err(|e| DbError::Connection(e.to_string()))?;

        Client::connect(cfg, tcp.compat_write())
            .await
            .map_err(|e| DbError::Connection(e.to_string()))
    }

    fn col_to_cell(data: &ColumnData<'_>) -> CellValue {
        match data {
            ColumnData::U8(Some(v)) => CellValue::Int(*v as i64),
            ColumnData::I16(Some(v)) => CellValue::Int(*v as i64),
            ColumnData::I32(Some(v)) => CellValue::Int(*v as i64),
            ColumnData::I64(Some(v)) => CellValue::Int(*v),
            ColumnData::F32(Some(v)) => CellValue::Float(*v as f64),
            ColumnData::F64(Some(v)) => CellValue::Float(*v),
            ColumnData::Bit(Some(b)) => CellValue::Bool(*b),
            ColumnData::String(Some(s)) => CellValue::Text(s.to_string()),
            ColumnData::Guid(Some(g)) => CellValue::Text(g.to_string()),
            ColumnData::Numeric(Some(n)) => CellValue::Text(n.to_string()),
            ColumnData::Binary(Some(b)) => CellValue::Bytes(format!("<{} bytes>", b.len())),
            ColumnData::Date(Some(d)) => CellValue::Text(format!("{:?}", d)),
            ColumnData::Time(Some(t)) => CellValue::Text(format!("{:?}", t)),
            ColumnData::DateTime(Some(dt)) => CellValue::Text(format!("{:?}", dt)),
            ColumnData::SmallDateTime(Some(dt)) => CellValue::Text(format!("{:?}", dt)),
            ColumnData::DateTime2(Some(dt)) => CellValue::Text(format!("{:?}", dt)),
            ColumnData::DateTimeOffset(Some(dt)) => CellValue::Text(format!("{:?}", dt)),
            _ => CellValue::Null,
        }
    }
}

#[async_trait]
impl DatabaseEngine for MssqlEngine {
    async fn test_connection(&self) -> Result<ServerInfo, DbError> {
        let start = Instant::now();
        let mut client = self.connect().await?;
        let row = client
            .simple_query("SELECT @@VERSION")
            .await
            .map_err(|e| DbError::Query(e.to_string()))?
            .into_row()
            .await
            .map_err(|e| DbError::Query(e.to_string()))?;
        let version = row
            .and_then(|r| r.get::<&str, _>(0).map(|s| s.lines().next().unwrap_or("SQL Server").to_string()))
            .unwrap_or_else(|| "SQL Server".to_string());
        Ok(ServerInfo {
            version,
            latency_ms: start.elapsed().as_millis() as u64,
        })
    }

    async fn list_schemas(&self) -> Result<Vec<String>, DbError> {
        let mut client = self.connect().await?;
        let rows = client
            .simple_query(
                "SELECT name FROM sys.schemas
                 WHERE name NOT IN ('sys', 'INFORMATION_SCHEMA', 'guest')
                   AND name NOT LIKE 'db_%'
                 ORDER BY name",
            )
            .await
            .map_err(|e| DbError::Query(e.to_string()))?
            .into_first_result()
            .await
            .map_err(|e| DbError::Query(e.to_string()))?;

        Ok(rows
            .into_iter()
            .filter_map(|r| r.get::<&str, _>(0).map(|s| s.to_string()))
            .collect())
    }

    async fn list_tables(&self, schema: &str) -> Result<Vec<TableMeta>, DbError> {
        let mut client = self.connect().await?;
        let rows = client
            .query(
                "SELECT TABLE_NAME, TABLE_TYPE FROM INFORMATION_SCHEMA.TABLES
                 WHERE TABLE_SCHEMA = @P1 ORDER BY TABLE_TYPE, TABLE_NAME",
                &[&schema],
            )
            .await
            .map_err(|e| DbError::Query(e.to_string()))?
            .into_first_result()
            .await
            .map_err(|e| DbError::Query(e.to_string()))?;

        Ok(rows
            .into_iter()
            .map(|r| TableMeta {
                name: r.get::<&str, _>(0).unwrap_or("").to_string(),
                table_type: r.get::<&str, _>(1).unwrap_or("BASE TABLE").to_string(),
                estimated_rows: None,
            })
            .collect())
    }

    async fn get_table_columns(&self, schema: &str, table: &str) -> Result<Vec<ColumnMeta>, DbError> {
        let mut client = self.connect().await?;
        let rows = client
            .query(
                "SELECT c.COLUMN_NAME, c.DATA_TYPE, c.IS_NULLABLE,
                        CASE WHEN EXISTS (
                          SELECT 1 FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS tc
                          JOIN INFORMATION_SCHEMA.KEY_COLUMN_USAGE kcu
                            ON tc.CONSTRAINT_NAME = kcu.CONSTRAINT_NAME
                           AND tc.TABLE_SCHEMA = kcu.TABLE_SCHEMA
                          WHERE tc.CONSTRAINT_TYPE = 'PRIMARY KEY'
                            AND tc.TABLE_SCHEMA = c.TABLE_SCHEMA
                            AND tc.TABLE_NAME = c.TABLE_NAME
                            AND kcu.COLUMN_NAME = c.COLUMN_NAME
                        ) THEN 1 ELSE 0 END AS is_pk
                 FROM INFORMATION_SCHEMA.COLUMNS c
                 WHERE c.TABLE_SCHEMA = @P1 AND c.TABLE_NAME = @P2
                 ORDER BY c.ORDINAL_POSITION",
                &[&schema, &table],
            )
            .await
            .map_err(|e| DbError::Query(e.to_string()))?
            .into_first_result()
            .await
            .map_err(|e| DbError::Query(e.to_string()))?;

        Ok(rows
            .into_iter()
            .map(|r| ColumnMeta {
                name: r.get::<&str, _>(0).unwrap_or("").to_string(),
                data_type: r.get::<&str, _>(1).unwrap_or("").to_string(),
                nullable: r.get::<&str, _>(2).unwrap_or("YES") == "YES",
                is_primary_key: r.get::<i32, _>(3).unwrap_or(0) == 1,
            })
            .collect())
    }

    async fn list_indexes(&self, schema: &str, table: &str) -> Result<Vec<IndexMeta>, DbError> {
        let mut client = self.connect().await?;
        let full_name = format!("{}.{}", schema, table);
        let rows = client
            .query(
                "SELECT i.name, i.is_unique, i.is_primary_key, i.type_desc,
                        STRING_AGG(c.name, ', ') WITHIN GROUP (ORDER BY ic.key_ordinal) AS cols
                 FROM sys.indexes i
                 JOIN sys.index_columns ic ON i.object_id = ic.object_id AND i.index_id = ic.index_id
                 JOIN sys.columns c ON ic.object_id = c.object_id AND ic.column_id = c.column_id
                 WHERE i.object_id = OBJECT_ID(@P1) AND i.name IS NOT NULL
                 GROUP BY i.name, i.is_unique, i.is_primary_key, i.type_desc",
                &[&full_name],
            )
            .await
            .map_err(|e| DbError::Query(e.to_string()))?
            .into_first_result()
            .await
            .map_err(|e| DbError::Query(e.to_string()))?;

        Ok(rows
            .into_iter()
            .map(|r| IndexMeta {
                name: r.get::<&str, _>(0).unwrap_or("").to_string(),
                is_unique: r.get::<bool, _>(1).unwrap_or(false),
                is_primary: r.get::<bool, _>(2).unwrap_or(false),
                index_type: r.get::<&str, _>(3).unwrap_or("NONCLUSTERED").to_string(),
                columns: r.get::<&str, _>(4).unwrap_or("").to_string(),
            })
            .collect())
    }

    async fn get_table_ddl(&self, schema: &str, table: &str) -> Result<String, DbError> {
        let cols = self.get_table_columns(schema, table).await?;
        let lines: Vec<String> = cols
            .iter()
            .map(|c| {
                format!(
                    "  [{}] {}{}",
                    c.name,
                    c.data_type,
                    if c.nullable { "" } else { " NOT NULL" }
                )
            })
            .collect();
        Ok(format!(
            "CREATE TABLE [{}].[{}] (\n{}\n);",
            schema,
            table,
            lines.join(",\n")
        ))
    }

    async fn get_schema_relations(&self, schema: &str) -> Result<Vec<ForeignKeyRelation>, DbError> {
        let mut client = self.connect().await?;
        let rows = client
            .query(
                "SELECT tp.name, cp.name, tr.name, cr.name
                 FROM sys.foreign_keys fk
                 JOIN sys.foreign_key_columns fkc ON fk.object_id = fkc.constraint_object_id
                 JOIN sys.tables tp ON fkc.parent_object_id = tp.object_id
                 JOIN sys.schemas sp ON tp.schema_id = sp.schema_id
                 JOIN sys.columns cp ON fkc.parent_object_id = cp.object_id AND fkc.parent_column_id = cp.column_id
                 JOIN sys.tables tr ON fkc.referenced_object_id = tr.object_id
                 JOIN sys.columns cr ON fkc.referenced_object_id = cr.object_id AND fkc.referenced_column_id = cr.column_id
                 WHERE sp.name = @P1",
                &[&schema],
            )
            .await
            .map_err(|e| DbError::Query(e.to_string()))?
            .into_first_result()
            .await
            .map_err(|e| DbError::Query(e.to_string()))?;

        Ok(rows
            .into_iter()
            .map(|r| ForeignKeyRelation {
                from_table: r.get::<&str, _>(0).unwrap_or("").to_string(),
                from_column: r.get::<&str, _>(1).unwrap_or("").to_string(),
                to_table: r.get::<&str, _>(2).unwrap_or("").to_string(),
                to_column: r.get::<&str, _>(3).unwrap_or("").to_string(),
            })
            .collect())
    }

    async fn explain_query(&self, sql: &str) -> Result<ExplainReport, DbError> {
        let mut client = self.connect().await?;
        client
            .simple_query("SET SHOWPLAN_TEXT ON")
            .await
            .map_err(|e| DbError::Query(e.to_string()))?
            .into_results()
            .await
            .map_err(|e| DbError::Query(e.to_string()))?;

        let rows = client
            .simple_query(sql)
            .await
            .map_err(|e| DbError::Query(e.to_string()))?
            .into_first_result()
            .await
            .map_err(|e| DbError::Query(e.to_string()))?;

        let _ = client.simple_query("SET SHOWPLAN_TEXT OFF").await;

        let mut nodes = Vec::new();
        let mut suggestions = Vec::new();
        let mut raw_lines = Vec::new();
        for (i, r) in rows.into_iter().enumerate() {
            let line = r.get::<&str, _>(0).unwrap_or("").to_string();
            raw_lines.push(line.clone());
            let is_seq = line.contains("Table Scan") || line.contains("Clustered Index Scan");
            if is_seq {
                suggestions.push(format!("Scan detected: {} — consider adding a nonclustered index.", line.trim()));
            }
            nodes.push(ExplainNode {
                id: format!("mssql-{}", i + 1),
                node_type: if is_seq { "Table/Index Scan".into() } else { "Plan Op".into() },
                relation: None,
                detail: line,
                cost: None,
                actual_time_ms: None,
                rows: None,
                is_seq_scan: is_seq,
                children: vec![],
            });
        }

        Ok(ExplainReport {
            dialect: "mssql".into(),
            nodes,
            suggestions,
            raw_output: raw_lines.join("\n"),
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
        let mut client = self.connect().await?;
        let mut stream = client
            .simple_query(sql)
            .await
            .map_err(|e| DbError::Query(e.to_string()))?;

        let mut sent_cols = false;
        let mut batch = Vec::with_capacity(256);
        let mut total_rows = 0usize;

        while let Some(item) = stream
            .try_next()
            .await
            .map_err(|e| DbError::Query(e.to_string()))?
        {
            if cancel_flag.load(Ordering::Relaxed) {
                return Err(DbError::Cancelled);
            }
            match item {
                QueryItem::Metadata(meta) => {
                    if !sent_cols {
                        let columns: Vec<ColumnMeta> = meta
                            .columns()
                            .iter()
                            .map(|c| ColumnMeta {
                                name: c.name().to_string(),
                                data_type: format!("{:?}", c.column_type()),
                                nullable: true,
                                is_primary_key: false,
                            })
                            .collect();
                        let _ = channel.send(QueryChunk::Columns { columns });
                        sent_cols = true;
                    }
                }
                QueryItem::Row(row) => {
                    if total_rows >= limit {
                        break;
                    }
                    let cells: Vec<CellValue> = row.into_iter().map(|d| Self::col_to_cell(&d)).collect();
                    batch.push(cells);
                    total_rows += 1;
                    if batch.len() >= 250 {
                        let _ = channel.send(QueryChunk::Rows {
                            rows: std::mem::take(&mut batch),
                        });
                    }
                }
            }
        }

        if !batch.is_empty() {
            let _ = channel.send(QueryChunk::Rows { rows: batch });
        }

        let _ = channel.send(QueryChunk::Done {
            row_count: total_rows,
            affected_rows: if sent_cols { None } else { Some(0) },
            elapsed_ms: start.elapsed().as_millis() as u64,
        });

        Ok(())
    }
}
