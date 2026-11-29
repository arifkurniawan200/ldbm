use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc,
};
use std::time::Instant;

use async_trait::async_trait;
use mysql_async::{prelude::*, OptsBuilder, Pool, Value};
use tauri::ipc::Channel;

use super::{
    CellValue, ColumnMeta, ConnectionConfig, DatabaseEngine, DbError, ExplainNode, ExplainReport,
    ForeignKeyRelation, IndexMeta, QueryChunk, ServerInfo, TableMeta,
};

pub struct MysqlEngine {
    pool: Pool,
    database: String,
}

impl MysqlEngine {
    pub fn new(config: &ConnectionConfig) -> Self {
        let host = config.host.as_deref().unwrap_or("localhost");
        let port = config.port.unwrap_or(3306);
        let user = config.username.as_deref().unwrap_or("root");
        let pass = config.password.as_deref().unwrap_or("");

        let opts = OptsBuilder::default()
            .ip_or_hostname(host)
            .tcp_port(port)
            .user(Some(user))
            .pass(Some(pass))
            .db_name(if config.database.is_empty() {
                None
            } else {
                Some(config.database.as_str())
            });

        Self {
            pool: Pool::new(opts),
            database: config.database.clone(),
        }
    }

    fn value_to_cell(val: Value) -> CellValue {
        match val {
            Value::NULL => CellValue::Null,
            Value::Int(n) => CellValue::Int(n),
            Value::UInt(u) => CellValue::Int(u as i64),
            Value::Float(f) => CellValue::Float(f as f64),
            Value::Double(d) => CellValue::Float(d),
            Value::Bytes(b) => match String::from_utf8(b) {
                Ok(s) => CellValue::Text(s),
                Err(e) => CellValue::Bytes(format!("<{} bytes>", e.into_bytes().len())),
            },
            Value::Date(y, m, d, h, min, s, micro) => {
                if h == 0 && min == 0 && s == 0 && micro == 0 {
                    CellValue::Text(format!("{:04}-{:02}-{:02}", y, m, d))
                } else if micro > 0 {
                    CellValue::Text(format!(
                        "{:04}-{:02}-{:02} {:02}:{:02}:{:02}.{:06}",
                        y, m, d, h, min, s, micro
                    ))
                } else {
                    CellValue::Text(format!("{:04}-{:02}-{:02} {:02}:{:02}:{:02}", y, m, d, h, min, s))
                }
            }
            Value::Time(neg, d, h, m, s, micro) => {
                let sign = if neg { "-" } else { "" };
                let day_prefix = if d > 0 { format!("{}d ", d) } else { String::new() };
                if micro > 0 {
                    CellValue::Text(format!(
                        "{}{}{:02}:{:02}:{:02}.{:06}",
                        sign, day_prefix, h, m, s, micro
                    ))
                } else {
                    CellValue::Text(format!("{}{}{:02}:{:02}:{:02}", sign, day_prefix, h, m, s))
                }
            }
        }
    }
}

#[async_trait]
impl DatabaseEngine for MysqlEngine {
    async fn test_connection(&self) -> Result<ServerInfo, DbError> {
        let start = Instant::now();
        let mut conn = self
            .pool
            .get_conn()
            .await
            .map_err(|e| DbError::Connection(e.to_string()))?;
        let version: Option<String> = conn
            .query_first("SELECT VERSION()")
            .await
            .map_err(|e| DbError::Query(e.to_string()))?;
        Ok(ServerInfo {
            version: format!("MySQL {}", version.unwrap_or_else(|| "unknown".into())),
            latency_ms: start.elapsed().as_millis() as u64,
        })
    }

    async fn list_schemas(&self) -> Result<Vec<String>, DbError> {
        let mut conn = self
            .pool
            .get_conn()
            .await
            .map_err(|e| DbError::Connection(e.to_string()))?;
        let rows: Vec<String> = conn
            .query(
                "SELECT SCHEMA_NAME FROM information_schema.SCHEMATA
                 WHERE SCHEMA_NAME NOT IN ('information_schema', 'mysql', 'performance_schema', 'sys')
                 ORDER BY SCHEMA_NAME",
            )
            .await
            .map_err(|e| DbError::Query(e.to_string()))?;
        if rows.is_empty() && !self.database.is_empty() {
            return Ok(vec![self.database.clone()]);
        }
        Ok(rows)
    }

    async fn list_tables(&self, schema: &str) -> Result<Vec<TableMeta>, DbError> {
        let mut conn = self
            .pool
            .get_conn()
            .await
            .map_err(|e| DbError::Connection(e.to_string()))?;
        let rows: Vec<(String, String, Option<i64>)> = conn
            .exec(
                "SELECT TABLE_NAME, TABLE_TYPE, TABLE_ROWS
                 FROM information_schema.TABLES
                 WHERE TABLE_SCHEMA = ?
                 ORDER BY TABLE_TYPE, TABLE_NAME",
                (schema,),
            )
            .await
            .map_err(|e| DbError::Query(e.to_string()))?;

        Ok(rows
            .into_iter()
            .map(|(name, table_type, estimated_rows)| TableMeta {
                name,
                table_type,
                estimated_rows,
            })
            .collect())
    }

    async fn get_table_columns(&self, schema: &str, table: &str) -> Result<Vec<ColumnMeta>, DbError> {
        let mut conn = self
            .pool
            .get_conn()
            .await
            .map_err(|e| DbError::Connection(e.to_string()))?;
        let rows: Vec<(String, String, String, String)> = conn
            .exec(
                "SELECT COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE, COLUMN_KEY
                 FROM information_schema.COLUMNS
                 WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?
                 ORDER BY ORDINAL_POSITION",
                (schema, table),
            )
            .await
            .map_err(|e| DbError::Query(e.to_string()))?;

        Ok(rows
            .into_iter()
            .map(|(name, data_type, nullable, key)| ColumnMeta {
                name,
                data_type,
                nullable: nullable == "YES",
                is_primary_key: key == "PRI",
            })
            .collect())
    }

    async fn list_indexes(&self, schema: &str, table: &str) -> Result<Vec<IndexMeta>, DbError> {
        let mut conn = self
            .pool
            .get_conn()
            .await
            .map_err(|e| DbError::Connection(e.to_string()))?;

        let rows: Vec<(String, i64, String, String)> = conn
            .exec(
                "SELECT INDEX_NAME, NON_UNIQUE, INDEX_TYPE,
                        GROUP_CONCAT(COLUMN_NAME ORDER BY SEQ_IN_INDEX SEPARATOR ', ')
                 FROM information_schema.STATISTICS
                 WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?
                 GROUP BY INDEX_NAME, NON_UNIQUE, INDEX_TYPE
                 ORDER BY (INDEX_NAME = 'PRIMARY') DESC, INDEX_NAME",
                (schema, table),
            )
            .await
            .map_err(|e| DbError::Query(e.to_string()))?;

        Ok(rows
            .into_iter()
            .map(|(name, non_unique, index_type, columns)| IndexMeta {
                is_primary: name == "PRIMARY",
                name,
                columns,
                is_unique: non_unique == 0,
                index_type,
            })
            .collect())
    }

    async fn get_table_ddl(&self, schema: &str, table: &str) -> Result<String, DbError> {
        let mut conn = self
            .pool
            .get_conn()
            .await
            .map_err(|e| DbError::Connection(e.to_string()))?;
        let s = schema.replace('`', "``");
        let t = table.replace('`', "``");
        let sql = format!("SHOW CREATE TABLE `{}`.`{}`", s, t);
        let row: Option<(String, String)> = conn
            .query_first(sql)
            .await
            .map_err(|e| DbError::Query(e.to_string()))?;
        Ok(row
            .map(|(_, ddl)| format!("{};", ddl.trim_end_matches(';')))
            .unwrap_or_default())
    }

    async fn get_schema_relations(&self, schema: &str) -> Result<Vec<ForeignKeyRelation>, DbError> {
        let mut conn = self
            .pool
            .get_conn()
            .await
            .map_err(|e| DbError::Connection(e.to_string()))?;

        let rows: Vec<(String, String, String, String)> = conn
            .exec(
                "SELECT TABLE_NAME, COLUMN_NAME, REFERENCED_TABLE_NAME, REFERENCED_COLUMN_NAME
                 FROM information_schema.KEY_COLUMN_USAGE
                 WHERE TABLE_SCHEMA = ? AND REFERENCED_TABLE_NAME IS NOT NULL",
                (schema,),
            )
            .await
            .map_err(|e| DbError::Query(e.to_string()))?;

        Ok(rows
            .into_iter()
            .map(|(from_table, from_column, to_table, to_column)| ForeignKeyRelation {
                from_table,
                from_column,
                to_table,
                to_column,
            })
            .collect())
    }

    async fn explain_query(&self, sql: &str) -> Result<ExplainReport, DbError> {
        let mut conn = self
            .pool
            .get_conn()
            .await
            .map_err(|e| DbError::Connection(e.to_string()))?;
        let explain_sql = format!("EXPLAIN FORMAT=JSON {}", sql.trim().trim_end_matches(';'));
        let raw_output: String = conn
            .query_first(explain_sql)
            .await
            .map_err(|e| DbError::Query(e.to_string()))?
            .unwrap_or_default();

        let mut nodes = Vec::new();
        let mut suggestions = Vec::new();

        if let Ok(json_val) = serde_json::from_str::<serde_json::Value>(&raw_output) {
            fn collect_mysql_tables(
                v: &serde_json::Value,
                nodes: &mut Vec<ExplainNode>,
                suggestions: &mut Vec<String>,
            ) {
                if let Some(obj) = v.as_object() {
                    if let Some(tbl) = obj.get("table").and_then(|t| t.as_object()) {
                        let name = tbl
                            .get("table_name")
                            .and_then(|x| x.as_str())
                            .unwrap_or("table")
                            .to_string();
                        let access = tbl
                            .get("access_type")
                            .and_then(|x| x.as_str())
                            .unwrap_or("unknown")
                            .to_string();
                        let rows = tbl
                            .get("rows_examined_per_scan")
                            .and_then(|x| x.as_i64());
                        let is_seq = access == "ALL";
                        if is_seq {
                            suggestions.push(format!(
                                "Full table scan (access_type: ALL) on '{}' — consider adding an index.",
                                name
                            ));
                        }
                        nodes.push(ExplainNode {
                            id: format!("mysql-{}", nodes.len() + 1),
                            node_type: format!("Access: {}", access),
                            relation: Some(name),
                            detail: tbl
                                .get("attached_condition")
                                .and_then(|x| x.as_str())
                                .unwrap_or("")
                                .to_string(),
                            cost: None,
                            actual_time_ms: None,
                            rows,
                            is_seq_scan: is_seq,
                            children: vec![],
                        });
                    }
                    for val in obj.values() {
                        collect_mysql_tables(val, nodes, suggestions);
                    }
                } else if let Some(arr) = v.as_array() {
                    for item in arr {
                        collect_mysql_tables(item, nodes, suggestions);
                    }
                }
            }
            collect_mysql_tables(&json_val, &mut nodes, &mut suggestions);
        }

        Ok(ExplainReport {
            dialect: "mysql".into(),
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
        let mut conn = self
            .pool
            .get_conn()
            .await
            .map_err(|e| DbError::Connection(e.to_string()))?;

        let mut result = conn.query_iter(sql).await.map_err(|e| {
            let snippet: String = sql.trim().chars().take(120).collect();
            let suffix = if sql.trim().chars().count() > 120 { "..." } else { "" };
            let detail = match &e {
                mysql_async::Error::Server(s) => {
                    format!("[{} / {}] {}", s.code, s.state, s.message)
                }
                other => other.to_string(),
            };
            DbError::Query(format!("{}\nStatement: {}{}", detail, snippet, suffix))
        })?;

        let cols_meta: Vec<ColumnMeta> = result
            .columns_ref()
            .iter()
            .map(|c| ColumnMeta {
                name: c.name_str().to_string(),
                data_type: format!("{:?}", c.column_type()),
                nullable: true,
                is_primary_key: false,
            })
            .collect();

        if cols_meta.is_empty() {
            let affected = result.affected_rows();
            drop(result);
            let _ = channel.send(QueryChunk::Done {
                row_count: 0,
                affected_rows: Some(affected),
                elapsed_ms: start.elapsed().as_millis() as u64,
            });
            return Ok(());
        }

        let _ = channel.send(QueryChunk::Columns {
            columns: cols_meta.clone(),
        });

        let mut batch = Vec::with_capacity(256);
        let mut total_rows = 0usize;

        while let Some(row) = result
            .next()
            .await
            .map_err(|e| DbError::Query(e.to_string()))?
        {
            if cancel_flag.load(Ordering::Relaxed) {
                return Err(DbError::Cancelled);
            }
            if total_rows >= limit {
                break;
            }
            let values = row.unwrap();
            let cells: Vec<CellValue> = values.into_iter().map(Self::value_to_cell).collect();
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
