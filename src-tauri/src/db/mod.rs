pub mod mssql;
pub mod mysql;
pub mod postgres;
pub mod sqlite;

use std::sync::{atomic::AtomicBool, Arc};

use async_trait::async_trait;
use serde::{Deserialize, Serialize};
use tauri::ipc::Channel;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum DbError {
    #[error("Connection failed: {0}")]
    Connection(String),
    #[error("Query execution failed: {0}")]
    Query(String),
    #[error("Query cancelled by user")]
    Cancelled,
    #[error("Unsupported operation: {0}")]
    Unsupported(String),
}

impl Serialize for DbError {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: serde::Serializer,
    {
        serializer.serialize_str(&self.to_string())
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DbKind {
    Sqlite,
    Postgres,
    Mysql,
    Mssql,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum EnvTag {
    Dev,
    Staging,
    Prod,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ConnectionConfig {
    pub id: String,
    pub name: String,
    pub kind: DbKind,
    pub env: EnvTag,
    pub host: Option<String>,
    pub port: Option<u16>,
    pub database: String,
    pub username: Option<String>,
    pub password: Option<String>,
    #[serde(default)]
    pub ssl_mode: Option<String>,
    #[serde(default)]
    pub auto_connect: Option<bool>,
    #[serde(default)]
    pub save_password: Option<bool>,
    #[serde(default)]
    pub ssh_enabled: Option<bool>,
    #[serde(default)]
    pub ssh_host: Option<String>,
    #[serde(default)]
    pub ssh_port: Option<u16>,
    #[serde(default)]
    pub ssh_user: Option<String>,
    #[serde(default)]
    pub ssh_key_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ServerInfo {
    pub version: String,
    pub latency_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TableMeta {
    pub name: String,
    pub table_type: String,
    pub estimated_rows: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ColumnMeta {
    pub name: String,
    pub data_type: String,
    pub nullable: bool,
    pub is_primary_key: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct IndexMeta {
    pub name: String,
    pub columns: String,
    pub is_unique: bool,
    pub is_primary: bool,
    pub index_type: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ForeignKeyRelation {
    pub from_table: String,
    pub from_column: String,
    pub to_table: String,
    pub to_column: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExplainNode {
    pub id: String,
    pub node_type: String,
    pub relation: Option<String>,
    pub detail: String,
    pub cost: Option<f64>,
    pub actual_time_ms: Option<f64>,
    pub rows: Option<i64>,
    pub is_seq_scan: bool,
    pub children: Vec<ExplainNode>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExplainReport {
    pub dialect: String,
    pub nodes: Vec<ExplainNode>,
    pub suggestions: Vec<String>,
    pub raw_output: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", content = "value")]
pub enum CellValue {
    Null,
    Bool(bool),
    Int(i64),
    Float(f64),
    Text(String),
    Bytes(String),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "event", content = "data")]
pub enum QueryChunk {
    Columns {
        columns: Vec<ColumnMeta>,
    },
    Rows {
        rows: Vec<Vec<CellValue>>,
    },
    Done {
        row_count: usize,
        affected_rows: Option<u64>,
        elapsed_ms: u64,
    },
}

#[async_trait]
pub trait DatabaseEngine: Send + Sync {
    async fn test_connection(&self) -> Result<ServerInfo, DbError>;
    async fn list_schemas(&self) -> Result<Vec<String>, DbError>;
    async fn list_tables(&self, schema: &str) -> Result<Vec<TableMeta>, DbError>;
    async fn get_table_columns(&self, schema: &str, table: &str) -> Result<Vec<ColumnMeta>, DbError>;
    async fn list_indexes(&self, schema: &str, table: &str) -> Result<Vec<IndexMeta>, DbError>;
    async fn get_table_ddl(&self, schema: &str, table: &str) -> Result<String, DbError>;
    async fn get_schema_relations(&self, schema: &str) -> Result<Vec<ForeignKeyRelation>, DbError>;
    async fn explain_query(&self, sql: &str) -> Result<ExplainReport, DbError>;
    async fn execute_query_stream(
        &self,
        sql: &str,
        limit: usize,
        cancel_flag: Arc<AtomicBool>,
        channel: Channel<QueryChunk>,
    ) -> Result<(), DbError>;
}
