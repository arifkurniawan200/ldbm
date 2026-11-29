---
name: tauri-windows-architecture
description: Architecture and best practices for building a super-lite Windows-first desktop application using Tauri v2, Rust, and WebView2. Use when scaffolding the Tauri project, configuring IPC commands/channels, managing window lifecycle, or packaging Windows installers/portable binaries.
---
# Tauri v2 Windows-First Architecture

## Performance & Footprint Budgets
- **Cold Start**: < 500ms to interactive window.
- **Idle RAM**: < 60 MB (Rust backend + WebView2).
- **Installer Size**: < 15 MB (NSIS/MSI) + optional Portable `.exe` build.
- **Zero Bundled Browser**: Rely on Windows 10/11 built-in Edge WebView2.

## Core Architectural Rules
1. **Rust Host Owns Lifecycle**:
   - Never couple app startup, shutdown, single-instance locking, or background query cancellation to the WebView renderer lifecycle.
   - Avoid calling window-showing or native modal APIs directly inside synchronous WebView2 IPC callbacks (can deadlock the Windows message loop). Offload side effects to Tokio async tasks.
2. **Typed IPC & Streaming Channels**:
   - Use `#[tauri::command]` for request/response operations (connect, test connection, execute DDL, get schema).
   - Use `tauri::ipc::Channel` for streaming large query result sets in chunks (e.g., 500–1000 rows per batch) so the UI renders immediately without buffering millions of rows in JSON.
3. **Capability-Based Security**:
   - Scope `src-tauri/capabilities/` strictly to required plugins (`dialog`, `fs` scoped to user-selected export paths, `clipboard-manager`, `store` or custom SQLite local state).
   - Never expose arbitrary shell execution to the frontend.
4. **Windows-Native Polish**:
   - Support custom titlebar or native Mica/dark titlebar sync with Windows theme.
   - Support `tauri-plugin-single-instance` and file associations (`.sql`, `.db`, `.sqlite`).
   - Provide both NSIS installer and standalone portable `.exe` in release builds.

## Recommended Project Layout
```text
ldbm/
├── src/                  # Frontend (React/Svelte + TypeScript + Vite)
├── src-tauri/
│   ├── src/
│   │   ├── main.rs       # Entrypoint
│   │   ├── lib.rs        # Tauri builder, plugins, state
│   │   ├── commands/     # Typed Tauri IPC commands
│   │   ├── db/           # Database engine traits & drivers
│   │   ├── security/     # Windows Credential Manager & SSH tunnel
│   │   └── state.rs      # AppState (connection pool registry, active queries)
│   ├── capabilities/     # Tauri v2 security capabilities
│   └── tauri.conf.json
└── docs/                 # Planning & architecture docs
```
