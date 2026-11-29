import { Channel, invoke } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
import type {
  CellValue,
  ColumnMeta,
  ConnectionConfig,
  ExplainReport,
  ForeignKeyRelation,
  HistoryEntry,
  IndexMeta,
  QueryChunk,
  SavedQuery,
  ServerInfo,
  TableMeta,
} from "../types/db";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export async function testConnection(config: ConnectionConfig): Promise<ServerInfo> {
  if (!isTauriRuntime()) {
    return { version: `${config.kind.toUpperCase()} (Browser Preview)`, latency_ms: 4 };
  }
  return invoke<ServerInfo>("test_connection", { config });
}

export async function connectDb(config: ConnectionConfig): Promise<ServerInfo> {
  if (!isTauriRuntime()) {
    return { version: `${config.kind.toUpperCase()} (Browser Preview)`, latency_ms: 5 };
  }
  return invoke<ServerInfo>("connect_db", { config });
}

export async function disconnectDb(connectionId: string): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke("disconnect_db", { connectionId });
}

export async function listSchemas(connectionId: string): Promise<string[]> {
  if (!isTauriRuntime()) return ["public"];
  return invoke<string[]>("list_schemas", { connectionId });
}

export async function listTables(connectionId: string, schema: string): Promise<TableMeta[]> {
  if (!isTauriRuntime()) {
    return [
      { name: "users", table_type: "BASE TABLE", estimated_rows: 48210 },
      { name: "orders", table_type: "BASE TABLE", estimated_rows: 192400 },
      { name: "payments", table_type: "BASE TABLE", estimated_rows: 189120 },
    ];
  }
  return invoke<TableMeta[]>("list_tables", { connectionId, schema });
}

export async function getTableColumns(
  connectionId: string,
  schema: string,
  table: string
): Promise<ColumnMeta[]> {
  if (!isTauriRuntime()) {
    return [
      { name: "id", data_type: "int8", nullable: false, is_primary_key: true },
      { name: "email", data_type: "varchar", nullable: false, is_primary_key: false },
      { name: "full_name", data_type: "text", nullable: true, is_primary_key: false },
    ];
  }
  return invoke<ColumnMeta[]>("get_table_columns", { connectionId, schema, table });
}

export async function listIndexes(
  connectionId: string,
  schema: string,
  table: string
): Promise<IndexMeta[]> {
  if (!isTauriRuntime()) {
    return [
      { name: `${table}_pkey`, columns: "id", is_unique: true, is_primary: true, index_type: "BTREE" },
      { name: `idx_${table}_email`, columns: "email", is_unique: true, is_primary: false, index_type: "BTREE" },
    ];
  }
  return invoke<IndexMeta[]>("list_indexes", { connectionId, schema, table });
}

export async function getTableDdl(
  connectionId: string,
  schema: string,
  table: string
): Promise<string> {
  if (!isTauriRuntime()) {
    return `CREATE TABLE "${schema}"."${table}" (\n  "id" int8 NOT NULL,\n  "email" varchar NOT NULL,\n  PRIMARY KEY ("id")\n);`;
  }
  return invoke<string>("get_table_ddl", { connectionId, schema, table });
}

export async function getSchemaRelations(
  connectionId: string,
  schema: string
): Promise<ForeignKeyRelation[]> {
  if (!isTauriRuntime()) {
    return [
      { from_table: "orders", from_column: "user_id", to_table: "users", to_column: "id" },
      { from_table: "payments", from_column: "order_id", to_table: "orders", to_column: "id" },
    ];
  }
  return invoke<ForeignKeyRelation[]>("get_schema_relations", { connectionId, schema });
}

export async function explainQuery(
  connectionId: string,
  sql: string
): Promise<ExplainReport> {
  if (!isTauriRuntime()) {
    return {
      dialect: "postgres",
      nodes: [
        {
          id: "pg-1",
          node_type: "Seq Scan",
          relation: "users",
          detail: "Filter: (status = 'active')",
          cost: 124.5,
          actual_time_ms: 4.2,
          rows: 1200,
          is_seq_scan: true,
          children: [],
        },
      ],
      suggestions: ["Seq Scan on 'users' (1200 rows) — consider adding an index for Filter: (status = 'active')"],
      raw_output: "[]",
    };
  }
  return invoke<ExplainReport>("explain_query", { connectionId, sql });
}

export async function executeQueryStream(
  connectionId: string,
  queryId: string,
  sql: string,
  limit: number,
  onChunk: (chunk: QueryChunk) => void
): Promise<void> {
  if (!isTauriRuntime()) {
    onChunk({
      event: "Columns",
      data: {
        columns: [
          { name: "id", data_type: "int8", nullable: false, is_primary_key: true },
          { name: "email", data_type: "varchar", nullable: false, is_primary_key: false },
          { name: "role", data_type: "text", nullable: true, is_primary_key: false },
        ],
      },
    });
    const demoRows: CellValue[][] = [
      [{ type: "Int", value: 1 }, { type: "Text", value: "arif@ldbm.dev" }, { type: "Text", value: "admin" }],
      [{ type: "Int", value: 2 }, { type: "Text", value: "siti@corp.id" }, { type: "Null" }],
    ];
    onChunk({ event: "Rows", data: { rows: demoRows } });
    onChunk({ event: "Done", data: { row_count: 2, affected_rows: null, elapsed_ms: 8 } });
    return;
  }

  const channel = new Channel<QueryChunk>();
  channel.onmessage = onChunk;
  return invoke("execute_query", {
    connectionId,
    queryId,
    sql,
    limit,
    onChunk: channel,
  });
}

export async function cancelQuery(queryId: string): Promise<boolean> {
  if (!isTauriRuntime()) return false;
  return invoke<boolean>("cancel_query", { queryId });
}

export async function listQueryHistory(limit = 100): Promise<HistoryEntry[]> {
  if (!isTauriRuntime()) return [];
  return invoke<HistoryEntry[]>("list_query_history", { limit });
}

export async function clearQueryHistory(): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke("clear_query_history");
}

export async function exportResultToFile(
  defaultFilename: string,
  extension: "csv" | "json" | "sql" | "md" | "svg",
  content: string
): Promise<boolean> {
  if (!isTauriRuntime()) {
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = defaultFilename;
    a.click();
    URL.revokeObjectURL(url);
    return true;
  }

  const path = await save({
    defaultPath: defaultFilename,
    filters: [{ name: extension.toUpperCase(), extensions: [extension] }],
  });
  if (!path) return false;
  await invoke("write_export_file", { path, content });
  return true;
}

export async function saveQuerySnippet(title: string, sql: string): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke("save_query_snippet", { title, sql });
}

export async function listQuerySnippets(): Promise<SavedQuery[]> {
  if (!isTauriRuntime()) return [];
  return invoke<SavedQuery[]>("list_query_snippets");
}

export async function deleteQuerySnippet(id: number): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke("delete_query_snippet", { id });
}

export async function saveConnectionSecret(
  connectionId: string,
  password?: string
): Promise<void> {
  if (!isTauriRuntime() || !password) return;
  try {
    await invoke("save_connection_secret", { connectionId, password });
  } catch {
    // Fallback gracefully if OS keyring is unavailable
  }
}

export async function deleteConnectionSecret(connectionId: string): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await invoke("delete_connection_secret", { connectionId });
  } catch {
    // Ignore keyring errors on delete
  }
}

export async function saveConnectionConfig(
  config: ConnectionConfig
): Promise<ConnectionConfig> {
  if (!isTauriRuntime()) {
    const { password: _pw, ...sanitized } = config;
    return sanitized;
  }
  return invoke<ConnectionConfig>("save_connection_config", { config });
}

export async function listConnectionConfigs(): Promise<ConnectionConfig[]> {
  if (!isTauriRuntime()) return [];
  return invoke<ConnectionConfig[]>("list_connection_configs");
}

export async function deleteConnectionConfig(connectionId: string): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke("delete_connection_config", { connectionId });
}

export async function reconnectDb(config: ConnectionConfig): Promise<ServerInfo> {
  if (!isTauriRuntime()) {
    return { version: `${config.kind.toUpperCase()} (Browser Preview)`, latency_ms: 4 };
  }
  return invoke<ServerInfo>("reconnect_db", { config });
}

export async function isPortableMode(): Promise<boolean> {
  if (!isTauriRuntime()) return false;
  return invoke<boolean>("is_portable_mode");
}
