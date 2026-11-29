use std::path::PathBuf;
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc,
};
use std::time::Instant;

use async_trait::async_trait;
use rusqlite::{types::ValueRef, Connection};
use tauri::ipc::Channel;
use tokio::task;

use super::{
    CellValue, ColumnMeta, DatabaseEngine, DbError, IndexMeta, QueryChunk, ServerInfo, TableMeta,
};

pub struct SqliteEngine {
    path: PathBuf,
}

impl SqliteEngine {
    pub fn new(database_path: &str) -> Self {
        Self {
            path: PathBuf::from(database_path),
        }
    }

    fn open(&self) -> Result<Connection, DbError> {
        Connection::open(&self.path).map_err(|e| DbError::Connection(e.to_string()))
    }
}

#[async_trait]
impl DatabaseEngine for SqliteEngine {
    async fn test_connection(&self) -> Result<ServerInfo, DbError> {
        let path = self.path.clone();
        task::spawn_blocking(move || {
            let start = Instant::now();
            let conn = Connection::open(&path).map_err(|e| DbError::Connection(e.to_string()))?;
            let version: String = conn
                .query_row("SELECT sqlite_version()", [], |r| r.get(0))
                .map_err(|e| DbError::Query(e.to_string()))?;
            Ok(ServerInfo {
                version: format!("SQLite {}", version),
                latency_ms: start.elapsed().as_millis() as u64,
            })
        })
        .await
        .map_err(|e| DbError::Connection(e.to_string()))?
    }

    async fn list_schemas(&self) -> Result<Vec<String>, DbError> {
        Ok(vec!["main".to_string()])
    }

    async fn list_tables(&self, _schema: &str) -> Result<Vec<TableMeta>, DbError> {
        let conn = self.open()?;
        task::spawn_blocking(move || {
            let mut stmt = conn
                .prepare(
                    "SELECT name, type FROM sqlite_master
                     WHERE type IN ('table', 'view') AND name NOT LIKE 'sqlite_%'
                     ORDER BY type, name",
                )
                .map_err(|e| DbError::Query(e.to_string()))?;

            let rows = stmt
                .query_map([], |row| {
                    Ok(TableMeta {
                        name: row.get(0)?,
                        table_type: row.get(1)?,
                        estimated_rows: None,
                    })
                })
                .map_err(|e| DbError::Query(e.to_string()))?;

            let mut tables = Vec::new();
            for item in rows {
                tables.push(item.map_err(|e| DbError::Query(e.to_string()))?);
            }
            Ok(tables)
        })
        .await
        .map_err(|e| DbError::Query(e.to_string()))?
    }

    async fn get_table_columns(
        &self,
        _schema: &str,
        table: &str,
    ) -> Result<Vec<ColumnMeta>, DbError> {
        let conn = self.open()?;
        let table_escaped = table.replace('"', "\"\"");
        task::spawn_blocking(move || {
            let sql = format!("PRAGMA table_info(\"{}\")", table_escaped);
            let mut stmt = conn.prepare(&sql).map_err(|e| DbError::Query(e.to_string()))?;
            let rows = stmt
                .query_map([], |row| {
                    let notnull: i64 = row.get(3)?;
                    let pk: i64 = row.get(5)?;
                    Ok(ColumnMeta {
                        name: row.get(1)?,
                        data_type: row.get::<_, String>(2).unwrap_or_else(|_| "TEXT".into()),
                        nullable: notnull == 0,
                        is_primary_key: pk > 0,
                    })
                })
                .map_err(|e| DbError::Query(e.to_string()))?;

            let mut cols = Vec::new();
            for c in rows {
                cols.push(c.map_err(|e| DbError::Query(e.to_string()))?);
            }
            Ok(cols)
        })
        .await
        .map_err(|e| DbError::Query(e.to_string()))?
    }

    async fn list_indexes(&self, _schema: &str, table: &str) -> Result<Vec<IndexMeta>, DbError> {
        let conn = self.open()?;
        let table_escaped = table.replace('"', "\"\"");
        task::spawn_blocking(move || {
            let sql = format!("PRAGMA index_list(\"{}\")", table_escaped);
            let mut stmt = conn.prepare(&sql).map_err(|e| DbError::Query(e.to_string()))?;
            let list_rows = stmt
                .query_map([], |row| {
                    Ok((
                        row.get::<_, String>(1)?,
                        row.get::<_, i64>(2)? != 0,
                        row.get::<_, String>(3).unwrap_or_default(),
                    ))
                })
                .map_err(|e| DbError::Query(e.to_string()))?;

            let mut indexes = Vec::new();
            for item in list_rows {
                let (idx_name, is_unique, origin) = item.map_err(|e| DbError::Query(e.to_string()))?;
                let idx_escaped = idx_name.replace('"', "\"\"");
                let info_sql = format!("PRAGMA index_info(\"{}\")", idx_escaped);
                let mut info_stmt = conn.prepare(&info_sql).map_err(|e| DbError::Query(e.to_string()))?;
                let col_rows = info_stmt
                    .query_map([], |r| r.get::<_, Option<String>>(2))
                    .map_err(|e| DbError::Query(e.to_string()))?;
                let mut col_names = Vec::new();
                for c in col_rows {
                    if let Some(name) = c.map_err(|e| DbError::Query(e.to_string()))? {
                        col_names.push(name);
                    }
                }
                indexes.push(IndexMeta {
                    name: idx_name,
                    columns: col_names.join(", "),
                    is_unique,
                    is_primary: origin == "pk",
                    index_type: "BTREE".to_string(),
                });
            }
            Ok(indexes)
        })
        .await
        .map_err(|e| DbError::Query(e.to_string()))?
    }

    async fn get_table_ddl(&self, _schema: &str, table: &str) -> Result<String, DbError> {
        let conn = self.open()?;
        let table_name = table.to_string();
        task::spawn_blocking(move || {
            let table_sql: String = conn
                .query_row(
                    "SELECT sql FROM sqlite_master WHERE type IN ('table', 'view') AND name = ?1",
                    [&table_name],
                    |r| r.get(0),
                )
                .map_err(|e| DbError::Query(e.to_string()))?;

            let mut idx_stmt = conn
                .prepare("SELECT sql FROM sqlite_master WHERE type = 'index' AND tbl_name = ?1 AND sql IS NOT NULL")
                .map_err(|e| DbError::Query(e.to_string()))?;
            let idx_rows = idx_stmt
                .query_map([&table_name], |r| r.get::<_, String>(0))
                .map_err(|e| DbError::Query(e.to_string()))?;

            let mut parts = vec![format!("{};", table_sql.trim_end_matches(';'))];
            for idx in idx_rows {
                let s = idx.map_err(|e| DbError::Query(e.to_string()))?;
                parts.push(format!("{};", s.trim_end_matches(';')));
            }
            Ok(parts.join("\n\n"))
        })
        .await
        .map_err(|e| DbError::Query(e.to_string()))?
    }

    async fn execute_query_stream(
        &self,
        sql: &str,
        limit: usize,
        cancel_flag: Arc<AtomicBool>,
        channel: Channel<QueryChunk>,
    ) -> Result<(), DbError> {
        let conn = self.open()?;
        let sql_owned = sql.trim().to_string();

        task::spawn_blocking(move || {
            let start = Instant::now();
            let mut stmt = conn
                .prepare(&sql_owned)
                .map_err(|e| DbError::Query(e.to_string()))?;

            let col_count = stmt.column_count();
            if col_count == 0 {
                let affected = stmt.execute([]).map_err(|e| DbError::Query(e.to_string()))?;
                let _ = channel.send(QueryChunk::Done {
                    row_count: 0,
                    affected_rows: Some(affected as u64),
                    elapsed_ms: start.elapsed().as_millis() as u64,
                });
                return Ok(());
            }

            let columns: Vec<ColumnMeta> = (0..col_count)
                .map(|i| ColumnMeta {
                    name: stmt.column_name(i).unwrap_or("col").to_string(),
                    data_type: "dynamic".to_string(),
                    nullable: true,
                    is_primary_key: false,
                })
                .collect();

            let _ = channel.send(QueryChunk::Columns { columns });

            let mut rows_iter = stmt.query([]).map_err(|e| DbError::Query(e.to_string()))?;
            let mut batch: Vec<Vec<CellValue>> = Vec::with_capacity(256);
            let mut total_rows = 0usize;

            while let Some(row) = rows_iter.next().map_err(|e| DbError::Query(e.to_string()))? {
                if cancel_flag.load(Ordering::Relaxed) {
                    return Err(DbError::Cancelled);
                }
                if total_rows >= limit {
                    break;
                }
                let mut cells = Vec::with_capacity(col_count);
                for i in 0..col_count {
                    let val = match row.get_ref(i).map_err(|e| DbError::Query(e.to_string()))? {
                        ValueRef::Null => CellValue::Null,
                        ValueRef::Integer(n) => CellValue::Int(n),
                        ValueRef::Real(f) => CellValue::Float(f),
                        ValueRef::Text(bytes) => {
                            CellValue::Text(String::from_utf8_lossy(bytes).to_string())
                        }
                        ValueRef::Blob(bytes) => {
                            CellValue::Bytes(format!("<{} bytes>", bytes.len()))
                        }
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
        })
        .await
        .map_err(|e| DbError::Query(e.to_string()))?
    }
}
