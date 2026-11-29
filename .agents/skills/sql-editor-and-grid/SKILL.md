---
name: sql-editor-and-grid
description: Lightweight frontend implementation for SQL editing (CodeMirror 6), schema-aware autocomplete, and high-performance virtualized data grids (100k+ rows at 60fps) with inline editing and export. Use when building the SQL editor, result table, or data export UI.
---
# SQL Editor & Virtualized Data Grid

## Why CodeMirror 6 (Not Monaco)
- Monaco Editor adds ~5–10 MB+ to bundle size and noticeably higher RAM/CPU overhead per tab.
- **CodeMirror 6** (`@codemirror/state`, `@codemirror/view`, `@codemirror/lang-sql`) is modular, ~150 KB gzipped, supports multiple SQL dialects (`PostgreSQL`, `MySQL`, `SQLite`, `MSSQL`), and handles multi-tab editing effortlessly.

## SQL Editor Requirements
1. **Dialect-Aware Highlighting & Autocomplete**:
   - Feed cached schema metadata (tables, views, columns, types) into CodeMirror's SQL `schema` completion source.
   - Support alias-aware column completion where possible.
2. **Execution UX**:
   - `Ctrl+Enter`: Execute statement at cursor (or selected text).
   - `Ctrl+Shift+Enter`: Execute entire script.
   - Multi-statement splitting in Rust/TS with per-statement timing and error line highlighting.
   - Query history (persisted locally in SQLite) with instant fuzzy search.
   - SQL Formatter (`sql-formatter`) with one shortcut (`Shift+Alt+F`).

## Virtualized Data Grid Requirements
1. **60fps Virtualization**:
   - Use `@tanstack/react-virtual` (or custom canvas/DOM virtualizer) for **both rows and columns**. Only render visible cells (~30 rows x ~15 cols = ~450 DOM nodes max).
2. **Data Inspection & Inline Editing**:
   - Distinguish `NULL` (italic muted badge) from empty string `""`.
   - Click cell to inspect long text/JSON in a lightweight side drawer (with JSON pretty-print).
   - Double-click cell to edit inline; track dirty cells in a pending changeset (`UPDATE`/`INSERT`/`DELETE`), preview generated SQL before committing (`Ctrl+S`), and allow revert.
3. **Export**:
   - Stream export directly from Rust backend to disk for large datasets (`CSV`, `JSON`, `SQL INSERT`, `Markdown table`) so the WebView never runs out of memory.
