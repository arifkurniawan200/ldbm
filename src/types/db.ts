export type DbKind = "sqlite" | "postgres" | "mysql" | "mssql";
export type EnvTag = "dev" | "staging" | "prod";

export interface ConnectionConfig {
  id: string;
  name: string;
  kind: DbKind;
  env: EnvTag;
  host?: string;
  port?: number;
  database: string;
  username?: string;
  password?: string;
  ssl_mode?: "disable" | "require";
  auto_connect?: boolean;
  save_password?: boolean;
  ssh_enabled?: boolean;
  ssh_host?: string;
  ssh_port?: number;
  ssh_user?: string;
  ssh_key_path?: string;
}

export interface ScriptMessage {
  id: string;
  sql: string;
  status: "ok" | "error";
  detail: string;
  elapsedMs: number;
}

export interface ServerInfo {
  version: string;
  latency_ms: number;
}

export interface TableMeta {
  name: string;
  table_type: string;
  estimated_rows: number | null;
}

export interface ColumnMeta {
  name: string;
  data_type: string;
  nullable: boolean;
  is_primary_key: boolean;
}

export interface IndexMeta {
  name: string;
  columns: string;
  is_unique: boolean;
  is_primary: boolean;
  index_type: string;
}

export interface ForeignKeyRelation {
  from_table: string;
  from_column: string;
  to_table: string;
  to_column: string;
}

export interface ExplainNode {
  id: string;
  node_type: string;
  relation: string | null;
  detail: string;
  cost: number | null;
  actual_time_ms: number | null;
  rows: number | null;
  is_seq_scan: boolean;
  children: ExplainNode[];
}

export interface ExplainReport {
  dialect: string;
  nodes: ExplainNode[];
  suggestions: string[];
  raw_output: string;
}

export type CellValue =
  | { type: "Null" }
  | { type: "Bool"; value: boolean }
  | { type: "Int"; value: number }
  | { type: "Float"; value: number }
  | { type: "Text"; value: string }
  | { type: "Bytes"; value: string };

export type QueryChunk =
  | { event: "Columns"; data: { columns: ColumnMeta[] } }
  | { event: "Rows"; data: { rows: CellValue[][] } }
  | { event: "Done"; data: { row_count: number; affected_rows: number | null; elapsed_ms: number } };

export interface PendingCellEdit {
  rowIdx: number;
  colIdx: number;
  columnName: string;
  newValue: string;
}

export interface QueryTab {
  id: string;
  title: string;
  sql: string;
  sourceTable?: string;
  tableColumns?: ColumnMeta[];
  tableIndexes?: IndexMeta[];
  tableDdl?: string;
  columns: ColumnMeta[];
  rows: CellValue[][];
  isRunning: boolean;
  activeQueryId?: string;
  error: string | null;
  elapsedMs: number | null;
  affectedRows: number | null;
}

export interface HistoryEntry {
  id: number;
  connection_name: string;
  sql: string;
  elapsed_ms: number | null;
  row_count: number | null;
  executed_at: string;
}

export interface SavedQuery {
  id: number;
  title: string;
  sql: string;
  created_at: string;
}
