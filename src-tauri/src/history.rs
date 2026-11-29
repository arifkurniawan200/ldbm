use std::path::PathBuf;
use std::sync::Mutex;

use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HistoryEntry {
    pub id: i64,
    pub connection_name: String,
    pub sql: String,
    pub elapsed_ms: Option<u64>,
    pub row_count: Option<usize>,
    pub executed_at: String,
}

pub struct HistoryStore {
    conn: Mutex<Connection>,
}

impl HistoryStore {
    pub fn open(app_data_dir: PathBuf) -> Result<Self, String> {
        std::fs::create_dir_all(&app_data_dir).map_err(|e| e.to_string())?;
        let db_path = app_data_dir.join("history.db");
        let conn = Connection::open(db_path).map_err(|e| e.to_string())?;
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS query_history (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                connection_name TEXT NOT NULL,
                sql TEXT NOT NULL,
                elapsed_ms INTEGER,
                row_count INTEGER,
                executed_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
            );",
        )
        .map_err(|e| e.to_string())?;

        Ok(Self {
            conn: Mutex::new(conn),
        })
    }

    pub fn record(
        &self,
        connection_name: &str,
        sql: &str,
        elapsed_ms: Option<u64>,
        row_count: Option<usize>,
    ) -> Result<(), String> {
        let guard = self.conn.lock().map_err(|e| e.to_string())?;
        guard
            .execute(
                "INSERT INTO query_history (connection_name, sql, elapsed_ms, row_count) VALUES (?1, ?2, ?3, ?4)",
                params![
                    connection_name,
                    sql,
                    elapsed_ms.map(|v| v as i64),
                    row_count.map(|v| v as i64)
                ],
            )
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn list(&self, limit: usize) -> Result<Vec<HistoryEntry>, String> {
        let guard = self.conn.lock().map_err(|e| e.to_string())?;
        let mut stmt = guard
            .prepare(
                "SELECT id, connection_name, sql, elapsed_ms, row_count, executed_at
                 FROM query_history ORDER BY id DESC LIMIT ?1",
            )
            .map_err(|e| e.to_string())?;

        let rows = stmt
            .query_map(params![limit as i64], |r| {
                Ok(HistoryEntry {
                    id: r.get(0)?,
                    connection_name: r.get(1)?,
                    sql: r.get(2)?,
                    elapsed_ms: r.get::<_, Option<i64>>(3)?.map(|v| v as u64),
                    row_count: r.get::<_, Option<i64>>(4)?.map(|v| v as usize),
                    executed_at: r.get(5)?,
                })
            })
            .map_err(|e| e.to_string())?;

        let mut items = Vec::new();
        for item in rows {
            items.push(item.map_err(|e| e.to_string())?);
        }
        Ok(items)
    }

    pub fn clear(&self) -> Result<(), String> {
        let guard = self.conn.lock().map_err(|e| e.to_string())?;
        guard
            .execute("DELETE FROM query_history", [])
            .map_err(|e| e.to_string())?;
        Ok(())
    }
}
