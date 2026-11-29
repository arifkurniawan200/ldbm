use std::collections::HashMap;
use std::sync::Arc;
use tokio::sync::RwLock;

use crate::db::{postgres::PostgresEngine, sqlite::SqliteEngine, ConnectionConfig, DatabaseEngine, DbKind};

pub struct AppState {
    pub connections: RwLock<HashMap<String, Arc<dyn DatabaseEngine>>>,
}

impl AppState {
    pub fn new() -> Self {
        Self {
            connections: RwLock::new(HashMap::new()),
        }
    }

    pub fn build_engine(config: &ConnectionConfig) -> Arc<dyn DatabaseEngine> {
        match config.kind {
            DbKind::Sqlite => Arc::new(SqliteEngine::new(&config.database)),
            DbKind::Postgres => Arc::new(PostgresEngine::new(config)),
        }
    }
}
