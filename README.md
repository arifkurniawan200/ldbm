# LDBM (Lite Database Manager)

Super-lite Windows-first database client (alternatif DBeaver) dibangun dengan **Tauri v2 + Rust + React/TypeScript + CodeMirror 6 + TanStack Virtual**.

## Target Performa
- **Cold Start:** `< 500 ms`
- **Idle RAM:** `40 – 80 MB`
- **Installer / Portable:** `< 15 MB`

## Fitur yang Sudah Tersedia (Milestone 1)
- **Database Engine Trait (Rust Async):**
  - **SQLite** (`rusqlite` bundled, tanpa dependency eksternal)
  - **PostgreSQL** (`tokio-postgres`)
- **Streaming Query Execution:** Hasil query di-stream per batch via `tauri::ipc::Channel` sehingga tidak membebani RAM.
- **CodeMirror 6 SQL Editor:** Syntax highlighting per dialect, schema-aware autocomplete, multi-tab (`Ctrl+T`), eksekusi cepat (`Ctrl+Enter`).
- **Virtualized Data Grid:** `@tanstack/react-virtual` (60fps), badge `NULL` yang jelas, dan **Row JSON Inspector**.
- **Safety & Productivity:** Environment badge (`DEV` / `STAGING` / `PROD` dengan konfirmasi ekstra untuk query destruktif) & Command Palette (`Ctrl+K`).

## Menjalankan di Windows
### Prasyarat
1. [Node.js 20+](https://nodejs.org/)
2. [Rust (rustup)](https://rustup.rs/) + Visual Studio C++ Build Tools (MSVC)
3. Microsoft Edge WebView2 (sudah terpasang bawaan di Windows 10/11)

### Development & Build
```bash
npm install
npm run tauri dev      # Menjalankan aplikasi desktop mode development
npm run tauri build    # Build installer Windows (.exe NSIS & .msi) di src-tauri/target/release/bundle/
```

## Dokumentasi & Skills
- Planning & Roadmap: [`docs/PLANNING.md`](docs/PLANNING.md)
- Project Agent Skills: `.agents/skills/`