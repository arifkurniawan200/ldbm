use tauri::{ipc::Channel, State};

use crate::db::{ColumnMeta, ConnectionConfig, DbError, QueryChunk, ServerInfo, TableMeta};
use crate::state::AppState;

#[tauri::command]
pub async fn test_connection(config: ConnectionConfig) -> Result<ServerInfo, DbError> {
    let engine = AppState::build_engine(&config);
    engine.test_connection().await
}

#[tauri::command]
pub async fn connect_db(
    state: State<'_, AppState>,
    config: ConnectionConfig,
) -> Result<ServerInfo, DbError> {
    let engine = AppState::build_engine(&config);
    let info = engine.test_connection().await?;
    state.connections.write().await.insert(config.id, engine);
    Ok(info)
}

#[tauri::command]
pub async fn disconnect_db(state: State<'_, AppState>, connection_id: String) -> Result<(), DbError> {
    state.connections.write().await.remove(&connection_id);
    Ok(())
}

#[tauri::command]
pub async fn list_schemas(
    state: State<'_, AppState>,
    connection_id: String,
) -> Result<Vec<String>, DbError> {
    let engine = {
        let guard = state.connections.read().await;
        guard
            .get(&connection_id)
            .cloned()
            .ok_or_else(|| DbError::Connection("Connection not active".into()))?
    };
    engine.list_schemas().await
}

#[tauri::command]
pub async fn list_tables(
    state: State<'_, AppState>,
    connection_id: String,
    schema: String,
) -> Result<Vec<TableMeta>, DbError> {
    let engine = {
        let guard = state.connections.read().await;
        guard
            .get(&connection_id)
            .cloned()
            .ok_or_else(|| DbError::Connection("Connection not active".into()))?
    };
    engine.list_tables(&schema).await
}

#[tauri::command]
pub async fn get_table_columns(
    state: State<'_, AppState>,
    connection_id: String,
    schema: String,
    table: String,
) -> Result<Vec<ColumnMeta>, DbError> {
    let engine = {
        let guard = state.connections.read().await;
        guard
            .get(&connection_id)
            .cloned()
            .ok_or_else(|| DbError::Connection("Connection not active".into()))?
    };
    engine.get_table_columns(&schema, &table).await
}

#[tauri::command]
pub async fn execute_query(
    state: State<'_, AppState>,
    connection_id: String,
    sql: String,
    limit: Option<usize>,
    on_chunk: Channel<QueryChunk>,
) -> Result<(), DbError> {
    let engine = {
        let guard = state.connections.read().await;
        guard
            .get(&connection_id)
            .cloned()
            .ok_or_else(|| DbError::Connection("Connection not active".into()))?
    };
    engine
        .execute_query_stream(&sql, limit.unwrap_or(1000), on_chunk)
        .await
}
