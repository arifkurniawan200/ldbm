# LDBM (Lite Database Manager) — Development Plan & Architecture

## 1. Latar Belakang & Target Performa
DBeaver menggunakan **Java (JVM) + Eclipse RCP + OSGi**, yang menyebabkan:
- Cold start lambat (10–20 detik).
- Konsumsi RAM tinggi (500 MB – 2+ GB saat idle atau membuka beberapa tab).
- UI terasa berat dan kurang responsif untuk task harian (browse table, quick query, inline edit).

**Target LDBM (Windows-First Super Lite DB Client):**
| Metrik | Target LDBM | DBeaver (Pembanding) |
| :--- | :--- | :--- |
| **Cold Start** | **< 500 ms** | 10 – 20 detik |
| **Idle RAM** | **40 – 80 MB** | 500 MB – 1.5 GB |
| **Installer / Portable Size** | **< 15 MB** | ~150+ MB (+ JRE) |
| **Grid Rendering** | **60 fps** (virtualized) | Sering lag di >10k rows |

---

## 2. Pilihan Tech Stack (Rekomendasi)
**Stack Utama: Tauri v2 (Rust) + React/TypeScript + Tailwind CSS + CodeMirror 6 + TanStack Virtual**

Mengapa Tauri v2 + Rust?
1. **Zero Bundled Browser**: Di Windows 10/11, Tauri memanfaatkan **Microsoft Edge WebView2** yang sudah terpasang di OS (berbeda dengan Electron yang mem-bundle Chromium ~150 MB).
2. **Native Async Backend (Rust + Tokio)**: Koneksi database, streaming hasil query, SSH tunneling, dan enkripsi kredensial berjalan native di Rust tanpa JVM/GC pauses.
3. **CodeMirror 6 (~150 KB)** menggantikan Monaco Editor (~5–10 MB) sehingga multi-tab SQL editor tetap sangat ringan.
4. **Windows Credential Manager**: Password & SSH passphrase disimpan aman menggunakan OS keyring (`keyring` crate), bukan plain text.

*Alternatif yang dipertimbangkan:*
- *Pure Rust GUI (`egui`/`iced`/`gpui`)*: RAM paling kecil (~25 MB), namun membangun SQL editor dengan autocomplete, IME, dan data grid kompleks memakan waktu 3–5x lebih lama.
- *C#/.NET 8 WinUI 3*: Sangat native di Windows, namun tidak cross-platform jika suatu saat butuh macOS/Linux.

---

## 3. Research Fitur (Prioritas & Anti-Bloat)

### Phase 1 — MVP (Core Daily Workflow)
Fokus pada 80% aktivitas developer/DBA sehari-hari:
1. **Connection Manager**:
   - Driver native: **PostgreSQL**, **MySQL / MariaDB**, **SQLite** (local file & drag-and-drop `.db`/`.sqlite`).
   - Environment tagging (`DEV` hijau, `STAGING` kuning, `PROD` merah dengan konfirmasi ekstra untuk `DELETE`/`DROP`/`UPDATE` tanpa `WHERE`).
   - Test Connection, SSL/TLS, & SSH Tunneling (`russh`).
   - Safe credential storage via Windows Credential Manager.
2. **Lazy-Loaded Schema Explorer**:
   - Tree view: Connection → Database → Schema → Tables / Views / Functions.
   - Instant filter (`Ctrl+P` / search box) tanpa memblokir UI.
3. **Lightweight SQL Editor**:
   - Multi-tab query editor (CodeMirror 6) dengan syntax highlighting per dialect.
   - Schema-aware autocomplete (nama tabel & kolom dari cache metadata).
   - `Ctrl+Enter` (run statement at cursor / selection), `Ctrl+Shift+Enter` (run all), Cancel running query.
   - Query History (tersimpan lokal di SQLite) + Saved Snippets + SQL Formatter.
4. **High-Performance Result & Table Grid**:
   - Virtualized rows & columns (hanya render sel yang terlihat di layar).
   - Server-side / streaming pagination (`LIMIT 1000` default agar RAM tidak meledak).
   - Visualisasi `NULL` yang jelas, cell inspector drawer (untuk JSON/Long Text), copy row as JSON/CSV/SQL.
   - Export langsung dari Rust stream ke **CSV**, **JSON**, dan **SQL INSERT**.

### Phase 2 — Power Features (Produktivitas Tinggi)
1. **Inline Cell Editing & Batch Commit**:
   - Double-click edit sel, highlight perubahan (dirty state), preview generated `UPDATE`/`INSERT`/`DELETE` SQL, lalu commit (`Ctrl+S`) atau revert.
2. **Table Structure Viewer & DDL Generator**:
   - Lihat & edit kolom, indexes, foreign keys, dan tab `DDL` (read-only/copy).
3. **SQL Server (MSSQL)** via native Rust `tiberius` driver.
4. **Command Palette (`Ctrl+K`)**:
   - Pindah koneksi, lompat ke tabel, buka query history, atau ganti tema hanya lewat keyboard.
5. **Visual `EXPLAIN ANALYZE`** sederhana untuk optimasi query.

### Phase 3 — Advanced & Ekosistem
1. **ERD Viewer (Lightweight)** berbasis SVG/Canvas hanya untuk schema aktif.
2. **Database Diff / Schema Compare** ringan.
3. **Portable `.exe` Mode** (config disimpan di folder yang sama untuk dibawa di USB/cloud sync).

### Anti-Bloat List (Yang Sengaja TIDAK Dibuat di Core)
Untuk menjaga LDBM tetap super lite:
- ❌ Tidak ada plugin marketplace berat ala Eclipse OSGi.
- ❌ Tidak ada built-in BI/dashboard charting kompleks, Git client penuh, atau ETL visual drag-and-drop.
- ❌ Tidak ada auto-fetch seluruh metadata semua database saat startup (semua *lazy-loaded* saat node di-expand).

---

## 4. Arsitektur Aplikasi

```text
┌──────────────────────────────────────────────────────────┐
│                WebView2 Frontend (React + TS)            │
│  ┌──────────────┐  ┌──────────────────┐  ┌────────────┐  │
│  │ Schema Tree  │  │ CodeMirror 6 SQL │  │ Inspector  │  │
│  │ (Lazy Load)  │  │ + Virtual Grid   │  │ (JSON/DDL) │  │
│  └──────┬───────┘  └────────┬─────────┘  └─────┬──────┘  │
└─────────┼───────────────────┼──────────────────┼─────────┘
          │ Tauri IPC (Commands & Streaming Channels)
┌─────────▼───────────────────▼──────────────────▼─────────┐
│                  Rust Core Backend (Tokio)               │
│  ┌──────────────┐  ┌──────────────────┐  ┌────────────┐  │
│  │ AppState &   │  │ DatabaseEngine   │  │ Keyring &  │  │
│  │ Query Cancel │  │ Trait + Pools    │  │ SSH Tunnel │  │
│  └──────────────┘  └────────┬─────────┘  └────────────┘  │
│         ┌───────────────────┼───────────────────┐        │
│         ▼                   ▼                   ▼        │
│   tokio-postgres       mysql_async          rusqlite     │
└──────────────────────────────────────────────────────────┘
```

---

## 5. Roadmap Implementasi
- **Milestone 1 (Week 1–2): Foundation & Connection Engine**
  - Scaffold Tauri v2 + Vite + React + Tailwind + TypeScript.
  - Implementasi `DatabaseEngine` trait untuk SQLite & PostgreSQL + Windows Keyring.
  - UI Layout 3-pane (Sidebar, Tabs, Status bar) + Connection Modal.
- **Milestone 2 (Week 3–4): SQL Editor & Streaming Grid**
  - Integrasi CodeMirror 6 + schema autocomplete.
  - Streaming query execution via `tauri::ipc::Channel` + `@tanstack/react-virtual` grid.
  - Query History & Cancellation (`CancellationToken`).
- **Milestone 3 (Week 5–6): Inline Editing, MySQL & Export**
  - Tambah driver MySQL/MariaDB (`mysql_async`) + SSH Tunnel (`russh`).
  - Inline cell editing dengan SQL preview & batch commit.
  - Streaming export (CSV, JSON, SQL) + Table Structure/DDL tab.
- **Milestone 4 (Week 7): Windows Polish & Packaging**
  - Command Palette (`Ctrl+K`), Dark/Light Windows theme sync, `PROD` safety guard.
  - Build NSIS installer & Portable `.exe` + benchmark RAM & startup time.
