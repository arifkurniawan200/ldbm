use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc,
};
use std::time::Instant;

use tauri::{ipc::Channel, State};

use crate::db::{
    ColumnMeta, ConnectionConfig, DbError, ExplainReport, ForeignKeyRelation, IndexMeta,
    QueryChunk, ServerInfo, TableMeta,
};
use crate::history::{HistoryEntry, SavedQuery};
use crate::security;
use crate::state::AppState;

fn with_stored_secret(
    mut config: ConnectionConfig,
    history: Option<&crate::history::HistoryStore>,
) -> ConnectionConfig {
    let missing = config.password.as_deref().unwrap_or("").is_empty();
    if missing && config.save_password.unwrap_or(true) {
        if let Some(secret) = security::get_secret(&config.id) {
            config.password = Some(secret);
        } else if let Some(h) = history {
            if let Some(pw) = h.get_connection_password(&config.id) {
                config.password = Some(pw);
            }
        }
    }
    config
}

#[tauri::command]
pub async fn test_connection(
    state: State<'_, AppState>,
    config: ConnectionConfig,
) -> Result<ServerInfo, DbError> {
    let resolved = with_stored_secret(config, state.history.as_ref());
    let engine = AppState::build_engine(&resolved);
    engine.test_connection().await
}

#[tauri::command]
pub async fn connect_db(
    state: State<'_, AppState>,
    config: ConnectionConfig,
) -> Result<ServerInfo, DbError> {
    let mut resolved = with_stored_secret(config, state.history.as_ref());
    state.ssh_tunnels.write().await.remove(&resolved.id);

    if resolved.ssh_enabled.unwrap_or(false) {
        let ssh_host = resolved
            .ssh_host
            .as_deref()
            .filter(|s| !s.trim().is_empty())
            .ok_or_else(|| DbError::Connection("SSH host is required when SSH tunnel is enabled".into()))?;
        let ssh_port = resolved.ssh_port.unwrap_or(22);
        let ssh_user = resolved
            .ssh_user
            .as_deref()
            .filter(|s| !s.trim().is_empty())
            .ok_or_else(|| DbError::Connection("SSH username is required".into()))?;
        let remote_host = resolved.host.as_deref().unwrap_or("127.0.0.1");
        let remote_port = resolved.port.unwrap_or(5432);

        let tunnel = security::ssh::SshTunnelHandle::start(
            ssh_host,
            ssh_port,
            ssh_user,
            resolved.ssh_key_path.as_deref(),
            remote_host,
            remote_port,
        )
        .map_err(DbError::Connection)?;

        resolved.host = Some("127.0.0.1".to_string());
        resolved.port = Some(tunnel.local_port);
        state
            .ssh_tunnels
            .write()
            .await
            .insert(resolved.id.clone(), tunnel);
    }

    let engine = AppState::build_engine(&resolved);
    let info = engine.test_connection().await?;
    state
        .connections
        .write()
        .await
        .insert(resolved.id.clone(), engine);
    state
        .connection_names
        .write()
        .await
        .insert(resolved.id, resolved.name);
    Ok(info)
}

#[tauri::command]
pub async fn disconnect_db(
    state: State<'_, AppState>,
    connection_id: String,
) -> Result<(), DbError> {
    state.connections.write().await.remove(&connection_id);
    state.connection_names.write().await.remove(&connection_id);
    state.ssh_tunnels.write().await.remove(&connection_id);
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
pub async fn list_indexes(
    state: State<'_, AppState>,
    connection_id: String,
    schema: String,
    table: String,
) -> Result<Vec<IndexMeta>, DbError> {
    let engine = {
        let guard = state.connections.read().await;
        guard
            .get(&connection_id)
            .cloned()
            .ok_or_else(|| DbError::Connection("Connection not active".into()))?
    };
    engine.list_indexes(&schema, &table).await
}

#[tauri::command]
pub async fn get_table_ddl(
    state: State<'_, AppState>,
    connection_id: String,
    schema: String,
    table: String,
) -> Result<String, DbError> {
    let engine = {
        let guard = state.connections.read().await;
        guard
            .get(&connection_id)
            .cloned()
            .ok_or_else(|| DbError::Connection("Connection not active".into()))?
    };
    engine.get_table_ddl(&schema, &table).await
}

#[tauri::command]
pub async fn get_schema_relations(
    state: State<'_, AppState>,
    connection_id: String,
    schema: String,
) -> Result<Vec<ForeignKeyRelation>, DbError> {
    let engine = {
        let guard = state.connections.read().await;
        guard
            .get(&connection_id)
            .cloned()
            .ok_or_else(|| DbError::Connection("Connection not active".into()))?
    };
    engine.get_schema_relations(&schema).await
}

#[tauri::command]
pub async fn explain_query(
    state: State<'_, AppState>,
    connection_id: String,
    sql: String,
) -> Result<ExplainReport, DbError> {
    let engine = {
        let guard = state.connections.read().await;
        guard
            .get(&connection_id)
            .cloned()
            .ok_or_else(|| DbError::Connection("Connection not active".into()))?
    };
    engine.explain_query(&sql).await
}

#[tauri::command]
pub async fn execute_query(
    state: State<'_, AppState>,
    connection_id: String,
    query_id: String,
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

    let cancel_flag = Arc::new(AtomicBool::new(false));
    state
        .active_queries
        .write()
        .await
        .insert(query_id.clone(), Arc::clone(&cancel_flag));

    let started = Instant::now();
    let result = engine
        .execute_query_stream(&sql, limit.unwrap_or(1000), cancel_flag, on_chunk)
        .await;

    state.active_queries.write().await.remove(&query_id);

    if result.is_ok() {
        if let Some(history) = &state.history {
            let conn_name = state
                .connection_names
                .read()
                .await
                .get(&connection_id)
                .cloned()
                .unwrap_or_else(|| "unknown".to_string());
            let _ = history.record(
                &conn_name,
                &sql,
                Some(started.elapsed().as_millis() as u64),
                None,
            );
        }
    }

    result
}

#[tauri::command]
pub async fn cancel_query(state: State<'_, AppState>, query_id: String) -> Result<bool, DbError> {
    let guard = state.active_queries.read().await;
    if let Some(flag) = guard.get(&query_id) {
        flag.store(true, Ordering::Relaxed);
        return Ok(true);
    }
    Ok(false)
}

#[tauri::command]
pub async fn list_query_history(
    state: State<'_, AppState>,
    limit: Option<usize>,
) -> Result<Vec<HistoryEntry>, DbError> {
    let Some(history) = &state.history else {
        return Ok(vec![]);
    };
    history
        .list(limit.unwrap_or(100))
        .map_err(DbError::Query)
}

#[tauri::command]
pub async fn clear_query_history(state: State<'_, AppState>) -> Result<(), DbError> {
    if let Some(history) = &state.history {
        history.clear().map_err(DbError::Query)?;
    }
    Ok(())
}

#[tauri::command]
pub async fn write_export_file(path: String, content: String) -> Result<(), DbError> {
    tokio::fs::write(path, content)
        .await
        .map_err(|e| DbError::Query(format!("Export failed: {}", e)))
}

#[tauri::command]
pub async fn save_connection_secret(
    connection_id: String,
    password: String,
) -> Result<(), DbError> {
    security::save_secret(&connection_id, &password).map_err(DbError::Connection)
}

#[tauri::command]
pub async fn delete_connection_secret(connection_id: String) -> Result<(), DbError> {
    security::delete_secret(&connection_id).map_err(DbError::Connection)
}

#[tauri::command]
pub async fn save_query_snippet(
    state: State<'_, AppState>,
    title: String,
    sql: String,
) -> Result<(), DbError> {
    if let Some(history) = &state.history {
        history.save_snippet(&title, &sql).map_err(DbError::Query)?;
    }
    Ok(())
}

#[tauri::command]
pub async fn list_query_snippets(state: State<'_, AppState>) -> Result<Vec<SavedQuery>, DbError> {
    let Some(history) = &state.history else {
        return Ok(vec![]);
    };
    history.list_snippets().map_err(DbError::Query)
}

#[tauri::command]
pub async fn delete_query_snippet(state: State<'_, AppState>, id: i64) -> Result<(), DbError> {
    if let Some(history) = &state.history {
        history.delete_snippet(id).map_err(DbError::Query)?;
    }
    Ok(())
}

#[tauri::command]
pub async fn save_connection_config(
    state: State<'_, AppState>,
    config: ConnectionConfig,
) -> Result<ConnectionConfig, DbError> {
    if let Some(pw) = config.password.as_deref() {
        if !pw.is_empty() {
            let _ = security::save_secret(&config.id, pw);
        }
    }
    if let Some(history) = &state.history {
        history.save_connection(&config).map_err(DbError::Connection)?;
    }
    let mut sanitized = config;
    sanitized.password = None;
    Ok(sanitized)
}

#[tauri::command]
pub async fn list_connection_configs(
    state: State<'_, AppState>,
) -> Result<Vec<ConnectionConfig>, DbError> {
    let Some(history) = &state.history else {
        return Ok(vec![]);
    };
    history.list_connections().map_err(DbError::Connection)
}

#[tauri::command]
pub async fn delete_connection_config(
    state: State<'_, AppState>,
    connection_id: String,
) -> Result<(), DbError> {
    state.connections.write().await.remove(&connection_id);
    state.connection_names.write().await.remove(&connection_id);
    state.ssh_tunnels.write().await.remove(&connection_id);
    let _ = security::delete_secret(&connection_id);
    if let Some(history) = &state.history {
        history
            .delete_connection(&connection_id)
            .map_err(DbError::Connection)?;
    }
    Ok(())
}

#[tauri::command]
pub async fn reconnect_db(
    state: State<'_, AppState>,
    config: ConnectionConfig,
) -> Result<ServerInfo, DbError> {
    state.connections.write().await.remove(&config.id);
    state.ssh_tunnels.write().await.remove(&config.id);
    connect_db(state, config).await
}

#[tauri::command]
pub fn is_portable_mode(state: State<'_, AppState>) -> bool {
    state.is_portable
}
