pub mod commands;
pub mod db;
pub mod history;
pub mod security;
pub mod state;

use history::HistoryStore;
use state::AppState;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let exe_dir = std::env::current_exe()
                .ok()
                .and_then(|p| p.parent().map(|d| d.to_path_buf()));
            let is_portable = exe_dir
                .as_ref()
                .map(|d| d.join("portable.flag").exists() || d.join("ldbm.portable").exists())
                .unwrap_or(false);

            let data_dir = if is_portable {
                exe_dir.map(|d| d.join("data"))
            } else {
                app.path().app_data_dir().ok()
            };

            let history = data_dir.and_then(|dir| HistoryStore::open(dir).ok());
            app.manage(AppState::new(history, is_portable));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::test_connection,
            commands::connect_db,
            commands::disconnect_db,
            commands::list_schemas,
            commands::list_tables,
            commands::get_table_columns,
            commands::list_indexes,
            commands::get_table_ddl,
            commands::get_schema_relations,
            commands::explain_query,
            commands::execute_query,
            commands::cancel_query,
            commands::list_query_history,
            commands::clear_query_history,
            commands::write_export_file,
            commands::save_connection_secret,
            commands::delete_connection_secret,
            commands::save_query_snippet,
            commands::list_query_snippets,
            commands::delete_query_snippet,
            commands::save_connection_config,
            commands::list_connection_configs,
            commands::delete_connection_config,
            commands::reconnect_db,
            commands::is_portable_mode,
        ])
        .run(tauri::generate_context!())
        .expect("error while running LDBM application");
}
