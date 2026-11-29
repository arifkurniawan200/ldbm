use std::path::PathBuf;
use std::sync::Mutex;

use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

use crate::db::{ConnectionConfig, DbKind, EnvTag};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HistoryEntry {
    pub id: i64,
    pub connection_name: String,
    pub sql: String,
    pub elapsed_ms: Option<u64>,
    pub row_count: Option<usize>,
    pub executed_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SavedQuery {
    pub id: i64,
    pub title: String,
    pub sql: String,
    pub created_at: String,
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
            );
            CREATE TABLE IF NOT EXISTS saved_queries (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                title TEXT NOT NULL,
                sql TEXT NOT NULL,
                created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
            );
            CREATE TABLE IF NOT EXISTS saved_connections (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                kind TEXT NOT NULL,
                env TEXT NOT NULL,
                host TEXT,
                port INTEGER,
                database_name TEXT NOT NULL,
                username TEXT,
                ssl_mode TEXT,
                auto_connect INTEGER NOT NULL DEFAULT 0,
                updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
            );",
        )
        .map_err(|e| e.to_string())?;

        for col_sql in [
            "ALTER TABLE saved_connections ADD COLUMN ssh_enabled INTEGER NOT NULL DEFAULT 0",
            "ALTER TABLE saved_connections ADD COLUMN ssh_host TEXT",
            "ALTER TABLE saved_connections ADD COLUMN ssh_port INTEGER",
            "ALTER TABLE saved_connections ADD COLUMN ssh_user TEXT",
            "ALTER TABLE saved_connections ADD COLUMN ssh_key_path TEXT",
            "ALTER TABLE saved_connections ADD COLUMN save_password INTEGER NOT NULL DEFAULT 1",
            "ALTER TABLE saved_connections ADD COLUMN saved_password TEXT",
        ] {
            let _ = conn.execute(col_sql, []);
        }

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

    pub fn save_snippet(&self, title: &str, sql: &str) -> Result<(), String> {
        let guard = self.conn.lock().map_err(|e| e.to_string())?;
        guard
            .execute(
                "INSERT INTO saved_queries (title, sql) VALUES (?1, ?2)",
                params![title, sql],
            )
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn list_snippets(&self) -> Result<Vec<SavedQuery>, String> {
        let guard = self.conn.lock().map_err(|e| e.to_string())?;
        let mut stmt = guard
            .prepare("SELECT id, title, sql, created_at FROM saved_queries ORDER BY id DESC")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                Ok(SavedQuery {
                    id: r.get(0)?,
                    title: r.get(1)?,
                    sql: r.get(2)?,
                    created_at: r.get(3)?,
                })
            })
            .map_err(|e| e.to_string())?;
        let mut items = Vec::new();
        for item in rows {
            items.push(item.map_err(|e| e.to_string())?);
        }
        Ok(items)
    }

    pub fn delete_snippet(&self, id: i64) -> Result<(), String> {
        let guard = self.conn.lock().map_err(|e| e.to_string())?;
        guard
            .execute("DELETE FROM saved_queries WHERE id = ?1", params![id])
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn save_connection(&self, cfg: &ConnectionConfig) -> Result<(), String> {
        let guard = self.conn.lock().map_err(|e| e.to_string())?;
        let kind_str = match cfg.kind {
            DbKind::Sqlite => "sqlite",
            DbKind::Postgres => "postgres",
            DbKind::Mysql => "mysql",
            DbKind::Mssql => "mssql",
        };
        let env_str = match cfg.env {
            EnvTag::Dev => "dev",
            EnvTag::Staging => "staging",
            EnvTag::Prod => "prod",
        };
        let save_pw = cfg.save_password.unwrap_or(true);
        let pw_to_store = if save_pw {
            cfg.password.as_deref().filter(|s| !s.is_empty())
        } else {
            None
        };
        guard
            .execute(
                "INSERT INTO saved_connections (id, name, kind, env, host, port, database_name, username, ssl_mode, auto_connect, ssh_enabled, ssh_host, ssh_port, ssh_user, ssh_key_path, save_password, saved_password, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, datetime('now', 'localtime'))
                 ON CONFLICT(id) DO UPDATE SET
                   name = excluded.name,
                   kind = excluded.kind,
                   env = excluded.env,
                   host = excluded.host,
                   port = excluded.port,
                   database_name = excluded.database_name,
                   username = excluded.username,
                   ssl_mode = excluded.ssl_mode,
                   auto_connect = excluded.auto_connect,
                   ssh_enabled = excluded.ssh_enabled,
                   ssh_host = excluded.ssh_host,
                   ssh_port = excluded.ssh_port,
                   ssh_user = excluded.ssh_user,
                   ssh_key_path = excluded.ssh_key_path,
                   save_password = excluded.save_password,
                   saved_password = COALESCE(excluded.saved_password, CASE WHEN excluded.save_password = 1 THEN saved_connections.saved_password ELSE NULL END),
                   updated_at = datetime('now', 'localtime')",
                params![
                    cfg.id,
                    cfg.name,
                    kind_str,
                    env_str,
                    cfg.host,
                    cfg.port.map(|p| p as i64),
                    cfg.database,
                    cfg.username,
                    cfg.ssl_mode,
                    if cfg.auto_connect.unwrap_or(false) { 1 } else { 0 },
                    if cfg.ssh_enabled.unwrap_or(false) { 1 } else { 0 },
                    cfg.ssh_host,
                    cfg.ssh_port.map(|p| p as i64),
                    cfg.ssh_user,
                    cfg.ssh_key_path,
                    if save_pw { 1 } else { 0 },
                    pw_to_store
                ],
            )
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn list_connections(&self) -> Result<Vec<ConnectionConfig>, String> {
        let guard = self.conn.lock().map_err(|e| e.to_string())?;
        let mut stmt = guard
            .prepare(
                "SELECT id, name, kind, env, host, port, database_name, username, ssl_mode, auto_connect,
                        ssh_enabled, ssh_host, ssh_port, ssh_user, ssh_key_path, save_password
                 FROM saved_connections ORDER BY name COLLATE NOCASE ASC",
            )
            .map_err(|e| e.to_string())?;

        let rows = stmt
            .query_map([], |r| {
                let kind_str: String = r.get(2)?;
                let env_str: String = r.get(3)?;
                let kind = match kind_str.as_str() {
                    "postgres" => DbKind::Postgres,
                    "mysql" => DbKind::Mysql,
                    "mssql" => DbKind::Mssql,
                    _ => DbKind::Sqlite,
                };
                let env = match env_str.as_str() {
                    "prod" => EnvTag::Prod,
                    "staging" => EnvTag::Staging,
                    _ => EnvTag::Dev,
                };
                Ok(ConnectionConfig {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    kind,
                    env,
                    host: r.get(4)?,
                    port: r.get::<_, Option<i64>>(5)?.map(|p| p as u16),
                    database: r.get(6)?,
                    username: r.get(7)?,
                    password: None,
                    ssl_mode: r.get(8)?,
                    auto_connect: Some(r.get::<_, i64>(9)? != 0),
                    ssh_enabled: Some(r.get::<_, i64>(10)? != 0),
                    ssh_host: r.get(11)?,
                    ssh_port: r.get::<_, Option<i64>>(12)?.map(|p| p as u16),
                    ssh_user: r.get(13)?,
                    ssh_key_path: r.get(14)?,
                    save_password: Some(r.get::<_, i64>(15).unwrap_or(1) != 0),
                })
            })
            .map_err(|e| e.to_string())?;

        let mut items = Vec::new();
        for item in rows {
            items.push(item.map_err(|e| e.to_string())?);
        }
        Ok(items)
    }

    pub fn get_connection_password(&self, id: &str) -> Option<String> {
        let guard = self.conn.lock().ok()?;
        guard
            .query_row(
                "SELECT saved_password FROM saved_connections WHERE id = ?1 AND save_password = 1",
                params![id],
                |r| r.get::<_, Option<String>>(0),
            )
            .ok()
            .flatten()
    }

    pub fn delete_connection(&self, id: &str) -> Result<(), String> {
        let guard = self.conn.lock().map_err(|e| e.to_string())?;
        guard
            .execute("DELETE FROM saved_connections WHERE id = ?1", params![id])
            .map_err(|e| e.to_string())?;
        Ok(())
    }
}
