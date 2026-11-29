use std::collections::HashMap;
use std::sync::{atomic::AtomicBool, Arc};
use tokio::sync::RwLock;

use crate::db::{
    mysql::MysqlEngine, postgres::PostgresEngine, sqlite::SqliteEngine, ConnectionConfig,
    DatabaseEngine, DbKind,
};
use crate::history::HistoryStore;

pub struct AppState {
    pub connections: RwLock<HashMap<String, Arc<dyn DatabaseEngine>>>,
    pub connection_names: RwLock<HashMap<String, String>>,
    pub active_queries: RwLock<HashMap<String, Arc<AtomicBool>>>,
    pub history: Option<HistoryStore>,
}

impl AppState {
    pub fn new(history: Option<HistoryStore>) -> Self {
        Self {
            connections: RwLock::new(HashMap::new()),
            connection_names: RwLock::new(HashMap::new()),
            active_queries: RwLock::new(HashMap::new()),
            history,
        }
    }

    pub fn build_engine(config: &ConnectionConfig) -> Arc<dyn DatabaseEngine> {
        match config.kind {
            DbKind::Sqlite => Arc::new(SqliteEngine::new(&config.database)),
            DbKind::Postgres => Arc::new(PostgresEngine::new(config)),
            DbKind::Mysql => Arc::new(MysqlEngine::new(config)),
        }
    }
}
