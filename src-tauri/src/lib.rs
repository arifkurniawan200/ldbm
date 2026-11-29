pub mod commands;
pub mod db;
pub mod state;

use state::AppState;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(AppState::new())
        .invoke_handler(tauri::generate_handler![
            commands::test_connection,
            commands::connect_db,
            commands::disconnect_db,
            commands::list_schemas,
            commands::list_tables,
            commands::get_table_columns,
            commands::execute_query,
        ])
        .run(tauri::generate_context!())
        .expect("error while running LDBM application");
}
