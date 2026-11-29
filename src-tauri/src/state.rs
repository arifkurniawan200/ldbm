use std::collections::HashMap;
use std::sync::{atomic::AtomicBool, Arc};
use tokio::sync::RwLock;

use crate::db::{
    mssql::MssqlEngine, mysql::MysqlEngine, postgres::PostgresEngine, sqlite::SqliteEngine,
    ConnectionConfig, DatabaseEngine, DbKind,
};
use crate::history::HistoryStore;
use crate::security::ssh::SshTunnelHandle;

pub struct AppState {
    pub connections: RwLock<HashMap<String, Arc<dyn DatabaseEngine>>>,
    pub connection_names: RwLock<HashMap<String, String>>,
    pub active_queries: RwLock<HashMap<String, Arc<AtomicBool>>>,
    pub ssh_tunnels: RwLock<HashMap<String, SshTunnelHandle>>,
    pub history: Option<HistoryStore>,
    pub is_portable: bool,
}

impl AppState {
    pub fn new(history: Option<HistoryStore>, is_portable: bool) -> Self {
        Self {
            connections: RwLock::new(HashMap::new()),
            connection_names: RwLock::new(HashMap::new()),
            active_queries: RwLock::new(HashMap::new()),
            ssh_tunnels: RwLock::new(HashMap::new()),
            history,
            is_portable,
        }
    }

    pub fn build_engine(config: &ConnectionConfig) -> Arc<dyn DatabaseEngine> {
        match config.kind {
            DbKind::Sqlite => Arc::new(SqliteEngine::new(&config.database)),
            DbKind::Postgres => Arc::new(PostgresEngine::new(config)),
            DbKind::Mysql => Arc::new(MysqlEngine::new(config)),
            DbKind::Mssql => Arc::new(MssqlEngine::new(config)),
        }
    }
}
