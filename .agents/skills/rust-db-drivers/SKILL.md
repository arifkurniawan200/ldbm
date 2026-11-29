---
name: rust-db-drivers
description: Unified async Rust database driver abstraction, streaming query execution, connection pooling, SSH tunneling, and secure credential storage for PostgreSQL, MySQL/MariaDB, SQLite, and SQL Server. Use when implementing backend database connectivity or query execution.
---
# Rust Database Drivers & Connection Engine

## Design Goal
Replace heavy JVM/JDBC drivers with native, async, memory-safe Rust drivers behind a unified `DatabaseEngine` trait.

## Supported Engines (Prioritized)
1. **PostgreSQL**: `tokio-postgres` + `deadpool-postgres` (or `sqlx` with `postgres` feature).
2. **MySQL / MariaDB**: `mysql_async` (or `sqlx` with `mysql` feature).
3. **SQLite**: `rusqlite` (bundled) wrapped in `tokio::task::spawn_blocking` for zero-dependency local DBs.
4. **SQL Server (MSSQL)** (Phase 2): `tiberius` + `tokio-util` (native TDS protocol in Rust).

## Unified Trait Pattern
Define a clean trait in `src-tauri/src/db/mod.rs`:
- `test_connection(&self, config: &ConnectionConfig) -> Result<ServerInfo, DbError>`
- `list_databases(&self) -> Result<Vec<String>, DbError>`
- `list_schemas(&self, db: &str) -> Result<Vec<String>, DbError>`
- `list_tables(&self, schema: &str) -> Result<Vec<TableMeta>, DbError>`
- `get_table_columns(&self, schema: &str, table: &str) -> Result<Vec<ColumnMeta>, DbError>`
- `execute_query_stream(&self, sql: &str, limit: usize, offset: usize, channel: Channel<QueryChunk>) -> Result<QuerySummary, DbError>`
- `cancel_query(&self, query_id: &str) -> Result<(), DbError>`

## Memory-Safe Streaming & Pagination
- **Never** `SELECT *` unbounded into a `Vec<Row>`.
- Default safe limit (e.g., `LIMIT 1000` or cursor/fetch-size streaming) with explicit "Load more" or server-side pagination.
- Serialize cell values into a compact typed enum (`CellValue::Null | Bool | Int | Float | Text | Bytes | Json | Timestamp`) to avoid bloated JSON payloads.
- Track active query handles (`CancellationToken` or DB backend PID/kill query) so users can cancel slow queries instantly.

## Security & Credentials
- **Passwords & SSH Keys**: Store secrets in **Windows Credential Manager** via the `keyring` crate, never in plain-text JSON config files.
- **Connection Configs**: Store non-secret metadata (host, port, user, db, color tag, SSH host) in local SQLite or encrypted JSON in `%APPDATA%/ldbm/`.
- **TLS & SSH Tunneling**: Support `rustls` for SSL/TLS and `russh` for built-in SSH port forwarding without requiring external `ssh.exe`.
