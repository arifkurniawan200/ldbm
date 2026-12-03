import { useEffect, useMemo, useRef, useState } from "react";
import { format as formatSql } from "sql-formatter";
import {
  ArrowRightLeft,
  BarChart3,
  BookmarkPlus,
  ChevronRight,
  Clock,
  Command,
  Copy,
  Database,
  Download,
  FolderOpen,
  GitCompare,
  HelpCircle,
  Moon,
  Network,
  PanelLeft,
  PanelRight,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  RotateCw,
  Search,
  ShieldCheck,
  Sparkles,
  Square,
  Sun,
  Table2,
  Trash2,
  Upload,
  Wand2,
  X,
  Zap,
} from "lucide-react";
import { CloneResultModal } from "./components/CloneResultModal";
import { ColumnStatsModal } from "./components/ColumnStatsModal";
import { ConnectionModal } from "./components/ConnectionModal";
import { ErdModal } from "./components/ErdModal";
import { ExplainView } from "./components/ExplainView";
import { HistoryModal } from "./components/HistoryModal";
import { ImportCsvModal } from "./components/ImportCsvModal";
import { JsonTreeView } from "./components/JsonTreeView";
import { MockDataModal } from "./components/MockDataModal";
import { ResultChart } from "./components/ResultChart";
import { ResultDiffView } from "./components/ResultDiffView";
import { formatCellText, ResultGrid } from "./components/ResultGrid";
import { SchemaDiffModal } from "./components/SchemaDiffModal";
import { ShortcutModal } from "./components/ShortcutModal";
import { SplashScreen } from "./components/SplashScreen";
import { SqlEditor } from "./components/SqlEditor";
import {
  cancelQuery,
  connectDb,
  deleteConnectionConfig,
  executeQueryStream,
  explainQuery,
  exportResultToFile,
  getSchemaRelations,
  getTableColumns,
  getTableDdl,
  isPortableMode,
  listConnectionConfigs,
  listIndexes,
  listSchemas,
  listTables,
  reconnectDb,
  saveConnectionConfig,
  saveQuerySnippet,
} from "./services/ipc";
import type {
  CellValue,
  ConnectionConfig,
  ExplainReport,
  ForeignKeyRelation,
  PendingCellEdit,
  QueryTab,
  ScriptMessage,
  TableMeta,
} from "./types/db";

const STORAGE_KEY = "ldbm_connections_v1";

function splitSqlStatements(sql: string): string[] {
  const stmts: string[] = [];
  let cur = "";
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (ch === "'" && !inDouble) {
      if (sql[i + 1] === "'") {
        cur += "''";
        i++;
        continue;
      }
      inSingle = !inSingle;
    } else if (ch === '"' && !inSingle) {
      inDouble = !inDouble;
    } else if (ch === ";" && !inSingle && !inDouble) {
      if (cur.trim()) stmts.push(cur.trim());
      cur = "";
      continue;
    }
    cur += ch;
  }
  if (cur.trim()) stmts.push(cur.trim());
  return stmts;
}

function extractQueriedTables(sql: string): string[] {
  const regex = /\b(?:FROM|JOIN|UPDATE|INTO)\s+(?:["`\[]?[a-zA-Z0-9_]+["`\]]?\.)?["`\[]?([a-zA-Z0-9_]+)["`\]]?/gi;
  const found = new Set<string>();
  let m: RegExpExecArray | null;
  while ((m = regex.exec(sql)) !== null) {
    if (m[1]) found.add(m[1]);
  }
  return Array.from(found);
}

function createTab(idx: number, sql = "SELECT 1 AS hello;"): QueryTab {
  return {
    id: crypto.randomUUID(),
    title: `query_${idx}.sql`,
    sql,
    columns: [],
    rows: [],
    isRunning: false,
    error: null,
    elapsedMs: null,
    affectedRows: null,
  };
}

export default function App() {
  const [connections, setConnections] = useState<ConnectionConfig[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });
  const [activeConnId, setActiveConnId] = useState<string | null>(null);
  const [serverVersion, setServerVersion] = useState<string>("Disconnected");
  const [schemas, setSchemas] = useState<string[]>([]);
  const [activeSchema, setActiveSchema] = useState<string>("main");
  const [tables, setTables] = useState<TableMeta[]>([]);
  const [schemaAutocomplete, setSchemaAutocomplete] = useState<Record<string, string[]>>({});
  const [tableFilter, setTableFilter] = useState("");

  const [tabs, setTabs] = useState<QueryTab[]>(() => {
    try {
      const raw = localStorage.getItem("ldbm_session_v1");
      if (raw) {
        const parsed = JSON.parse(raw) as {
          tabs?: Array<{ id: string; title: string; sql: string; sourceTable?: string }>;
        };
        if (parsed.tabs && parsed.tabs.length > 0) {
          return parsed.tabs.map((t, i) => ({
            ...createTab(i + 1, t.sql),
            id: t.id,
            title: t.title,
            sourceTable: t.sourceTable,
          }));
        }
      }
    } catch {
      // Ignore corrupt session
    }
    return [createTab(1)];
  });
  const [activeTabId, setActiveTabId] = useState<string>(() => {
    try {
      const raw = localStorage.getItem("ldbm_session_v1");
      if (raw) {
        const parsed = JSON.parse(raw) as { activeTabId?: string };
        if (parsed.activeTabId) return parsed.activeTabId;
      }
    } catch {
      // Ignore
    }
    return tabs[0].id;
  });
  const [limit, setLimit] = useState<number>(1000);
  const [selectedRowIdx, setSelectedRowIdx] = useState<number | null>(null);

  const [isDark, setIsDark] = useState<boolean>(
    () => localStorage.getItem("ldbm_theme") === "dark"
  );
  const [showSplash, setShowSplash] = useState(true);
  const [showSidebar, setShowSidebar] = useState(true);
  const [showInspector, setShowInspector] = useState(true);
  const [inspectorTab, setInspectorTab] = useState<"json" | "structure" | "indexes" | "ddl">("json");
  const [showConnModal, setShowConnModal] = useState(false);
  const [editingConn, setEditingConn] = useState<ConnectionConfig | null>(null);
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [showErdModal, setShowErdModal] = useState(false);
  const [showSchemaDiff, setShowSchemaDiff] = useState(false);
  const [showImportCsv, setShowImportCsv] = useState(false);
  const [showMockData, setShowMockData] = useState(false);
  const [isPortable, setIsPortable] = useState(false);
  const [showCmdPalette, setShowCmdPalette] = useState(false);
  const [showSqlPreview, setShowSqlPreview] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [maskPii, setMaskPii] = useState(false);
  const [showCloneModal, setShowCloneModal] = useState(false);
  const [profileColIdx, setProfileColIdx] = useState<number | null>(null);
  const [workspaceFiles, setWorkspaceFiles] = useState<Array<{ name: string; content: string }>>([]);
  const workspaceInputRef = useRef<HTMLInputElement>(null);
  const [resultViewTab, setResultViewTab] = useState<"results" | "messages" | "explain" | "chart" | "diff">("results");
  const [compareTabId, setCompareTabId] = useState<string | null>(null);
  const [txMode, setTxMode] = useState<"auto" | "atomic" | "dryrun">("auto");
  const [relations, setRelations] = useState<ForeignKeyRelation[]>([]);
  const [jumpToLoc, setJumpToLoc] = useState<{ line: number; col: number; nonce: number } | null>(null);
  const [scriptMessages, setScriptMessages] = useState<ScriptMessage[]>([]);
  const [explainReport, setExplainReport] = useState<ExplainReport | null>(null);
  const [explaining, setExplaining] = useState(false);
  const [whereFilter, setWhereFilter] = useState("");
  const [sortCol, setSortCol] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [paramPrompt, setParamPrompt] = useState<{
    sql: string;
    params: string[];
    values: Record<string, string>;
  } | null>(null);
  const [pendingEdits, setPendingEdits] = useState<PendingCellEdit[]>([]);
  const [cmdSearch, setCmdSearch] = useState("");
  const [gridSearch, setGridSearch] = useState("");
  const [editorHeight, setEditorHeight] = useState<number>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("ldbm_layout_v1") || "{}");
      return typeof saved.editorHeight === "number" ? saved.editorHeight : 176;
    } catch {
      return 176;
    }
  });
  const [sidebarWidth, setSidebarWidth] = useState<number>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("ldbm_layout_v1") || "{}");
      return typeof saved.sidebarWidth === "number" ? saved.sidebarWidth : 240;
    } catch {
      return 240;
    }
  });
  const [inspectorWidth, setInspectorWidth] = useState<number>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("ldbm_layout_v1") || "{}");
      return typeof saved.inspectorWidth === "number" ? saved.inspectorWidth : 288;
    } catch {
      return 288;
    }
  });
  const filterInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    localStorage.setItem(
      "ldbm_layout_v1",
      JSON.stringify({ editorHeight, sidebarWidth, inspectorWidth })
    );
  }, [editorHeight, sidebarWidth, inspectorWidth]);

  const startResizeEditor = (startY: number) => {
    const startH = editorHeight;
    const onMove = (ev: MouseEvent) => {
      setEditorHeight(Math.min(560, Math.max(72, startH + (ev.clientY - startY))));
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const startResizeSidebar = (startX: number) => {
    const startW = sidebarWidth;
    const onMove = (ev: MouseEvent) => {
      setSidebarWidth(Math.min(440, Math.max(180, startW + (ev.clientX - startX))));
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const startResizeInspector = (startX: number) => {
    const startW = inspectorWidth;
    const onMove = (ev: MouseEvent) => {
      setInspectorWidth(Math.min(540, Math.max(220, startW - (ev.clientX - startX))));
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const activeConn = useMemo(
    () => connections.find((c) => c.id === activeConnId) ?? null,
    [connections, activeConnId]
  );

  const activeTab = useMemo(
    () => tabs.find((t) => t.id === activeTabId) ?? tabs[0],
    [tabs, activeTabId]
  );

  const filteredGridRows = useMemo(() => {
    const q = gridSearch.trim().toLowerCase();
    if (!q) return activeTab.rows;
    return activeTab.rows.filter((row) =>
      row.some((cell) => formatCellText(cell).toLowerCase().includes(q))
    );
  }, [activeTab.rows, gridSearch]);

  const applySqlTemplate = (tpl: string) => {
    if (!tpl) return;
    const tbl = activeTab.sourceTable || tables[0]?.name || "table_name";
    const col = activeTab.columns[0]?.name || "column_name";
    const q = activeConn?.kind === "mysql" ? "`" : '"';
    const ref =
      activeConn?.kind === "postgres" && activeSchema
        ? `${q}${activeSchema}${q}.${q}${tbl}${q}`
        : `${q}${tbl}${q}`;
    let sql = "";
    if (tpl === "count_group") {
      sql = `SELECT ${q}${col}${q}, COUNT(*) AS total\nFROM ${ref}\nGROUP BY ${q}${col}${q}\nORDER BY total DESC\nLIMIT 50;`;
    } else if (tpl === "duplicates") {
      sql = `SELECT ${q}${col}${q}, COUNT(*) AS dup_count\nFROM ${ref}\nGROUP BY ${q}${col}${q}\nHAVING COUNT(*) > 1\nORDER BY dup_count DESC;`;
    } else if (tpl === "null_check") {
      sql = `SELECT COUNT(*) AS total_rows,\n  SUM(CASE WHEN ${q}${col}${q} IS NULL THEN 1 ELSE 0 END) AS null_rows\nFROM ${ref};`;
    } else if (tpl === "top_10") {
      sql = `SELECT *\nFROM ${ref}\nLIMIT 10;`;
    }
    if (sql) {
      updateTab(activeTab.id, { sql });
    }
  };

  useEffect(() => {
    const compact = tabs.map((t) => ({
      id: t.id,
      title: t.title,
      sql: t.sql,
      sourceTable: t.sourceTable,
    }));
    localStorage.setItem("ldbm_session_v1", JSON.stringify({ tabs: compact, activeTabId }));
  }, [tabs, activeTabId]);

  const errorLoc = useMemo(() => {
    if (!activeTab.error) return null;
    const m = activeTab.error.match(/Location:\s*Line\s+(\d+),\s*Col\s+(\d+)/i);
    if (!m) return null;
    return { line: Number(m[1]), col: Number(m[2]) };
  }, [activeTab.error]);

  useEffect(() => {
    const sanitized = connections.map(({ password: _pw, ...rest }) => rest);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(sanitized));
  }, [connections]);

  useEffect(() => {
    (async () => {
      try {
        setIsPortable(await isPortableMode());
        const stored = await listConnectionConfigs();
        if (stored.length > 0) {
          setConnections(stored);
          const autoConn = stored.find((c) => c.auto_connect);
          if (autoConn) {
            await handleConnect(autoConn);
          }
        } else if (connections.length > 0) {
          for (const legacy of connections) {
            await saveConnectionConfig(legacy);
          }
        }
      } catch {
        // Fallback to localStorage connections if unavailable
      }
    })();
  }, []);

  const queriedTables = useMemo(
    () => extractQueriedTables(activeTab.sql),
    [activeTab.sql]
  );

  useEffect(() => {
    if (!activeConnId || queriedTables.length === 0) return;
    queriedTables.forEach(async (tbl) => {
      if (schemaAutocomplete[tbl] && schemaAutocomplete[tbl].length > 0) return;
      try {
        const cols = await getTableColumns(activeConnId, activeSchema, tbl);
        if (cols.length > 0) {
          setSchemaAutocomplete((prev) => ({
            ...prev,
            [tbl]: cols.map((c) => c.name),
          }));
        }
      } catch {
        // Ignore if table name doesn't exist yet while typing
      }
    });
  }, [activeConnId, activeSchema, queriedTables.join(",")]);

  useEffect(() => {
    localStorage.setItem("ldbm_theme", isDark ? "dark" : "light");
    document.documentElement.classList.toggle("dark", isDark);
  }, [isDark]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setShowCmdPalette((v) => !v);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b") {
        e.preventDefault();
        setShowSidebar((v) => !v);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "t") {
        e.preventDefault();
        handleNewTab();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "p") {
        e.preventDefault();
        setShowSidebar(true);
        setTimeout(() => filterInputRef.current?.focus(), 20);
      } else if (e.key === "F1") {
        e.preventDefault();
        setShowShortcuts((v) => !v);
      } else if (
        e.key === "?" &&
        !(e.target instanceof HTMLInputElement) &&
        !(e.target instanceof HTMLTextAreaElement) &&
        !(e.target instanceof HTMLSelectElement) &&
        !(e.target as HTMLElement | null)?.closest?.(".cm-editor")
      ) {
        e.preventDefault();
        setShowShortcuts((v) => !v);
      } else if (e.key === "Escape") {
        setShowCmdPalette(false);
        setShowHistoryModal(false);
        setShowSqlPreview(false);
        setShowShortcuts(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [tabs.length]);

  const loadSchemaForConnection = async (config: ConnectionConfig, versionStr: string) => {
    setActiveConnId(config.id);
    setServerVersion(versionStr);
    const sch = await listSchemas(config.id);
    setSchemas(sch);
    const firstSchema = sch[0] ?? (config.kind === "postgres" ? "public" : "main");
    setActiveSchema(firstSchema);
    const tbls = await listTables(config.id, firstSchema);
    setTables(tbls);
    const map: Record<string, string[]> = {};
    tbls.forEach((t) => {
      map[t.name] = [];
    });
    setSchemaAutocomplete(map);
    getSchemaRelations(config.id, firstSchema)
      .then((rels) => setRelations(rels))
      .catch(() => setRelations([]));
  };

  const handleConnect = async (config: ConnectionConfig) => {
    try {
      const info = await connectDb(config);
      await loadSchemaForConnection(config, info.version);
    } catch (err) {
      updateTab(activeTab.id, {
        error: `${String(err)} — Tip: click Edit on '${config.name}' if password or SSL needs updating.`,
      });
    }
  };

  const handleReconnect = async (config: ConnectionConfig) => {
    try {
      const info = await reconnectDb(config);
      await loadSchemaForConnection(config, info.version);
      updateTab(activeTab.id, { error: null });
    } catch (err) {
      updateTab(activeTab.id, { error: String(err) });
    }
  };

  const handleSaveConnection = async (config: ConnectionConfig) => {
    const saved = await saveConnectionConfig(config);
    setConnections((prev) => {
      const exists = prev.some((c) => c.id === saved.id);
      return exists ? prev.map((c) => (c.id === saved.id ? saved : c)) : [...prev, saved];
    });
    setShowConnModal(false);
    setEditingConn(null);
    await handleReconnect(config);
  };

  const handleDeleteConnection = async (connId: string) => {
    await deleteConnectionConfig(connId);
    setConnections((prev) => prev.filter((c) => c.id !== connId));
    if (activeConnId === connId) {
      setActiveConnId(null);
      setServerVersion("Disconnected");
      setTables([]);
      setSchemas([]);
    }
  };

  const handleDuplicateConnection = async (conn: ConnectionConfig) => {
    const copy: ConnectionConfig = {
      ...conn,
      id: crypto.randomUUID(),
      name: `${conn.name} (copy)`,
    };
    const saved = await saveConnectionConfig(copy);
    setConnections((prev) => [...prev, saved]);
  };

  const handleRefreshSchema = async () => {
    if (!activeConnId) return;
    const tbls = await listTables(activeConnId, activeSchema);
    setTables(tbls);
  };

  const updateTab = (tabId: string, patch: Partial<QueryTab>) => {
    setTabs((prev) => prev.map((t) => (t.id === tabId ? { ...t, ...patch } : t)));
  };

  const handleNewTab = (initialSql = "SELECT 1;") => {
    const newTab = createTab(tabs.length + 1, initialSql);
    setTabs((prev) => [...prev, newTab]);
    setActiveTabId(newTab.id);
    setSelectedRowIdx(null);
  };

  const handleCloseTab = (tabId: string) => {
    if (tabs.length === 1) return;
    const next = tabs.filter((t) => t.id !== tabId);
    setTabs(next);
    if (activeTabId === tabId) {
      setActiveTabId(next[next.length - 1].id);
    }
  };

  const handleRunSql = async (sqlToRun: string, skipParams = false) => {
    if (!activeConnId) {
      updateTab(activeTab.id, { error: "No active connection. Add or select a connection first." });
      return;
    }

    if (!skipParams) {
      const stripped = sqlToRun.replace(/'[^']*'/g, "").replace(/::[a-zA-Z_]+/g, "");
      const matches = Array.from(stripped.matchAll(/(^|[^:]):([a-zA-Z_][a-zA-Z0-9_]*)/g)).map(
        (m) => m[2]
      );
      const uniqueParams = Array.from(new Set(matches));
      if (uniqueParams.length > 0) {
        const initVals: Record<string, string> = {};
        uniqueParams.forEach((p) => (initVals[p] = ""));
        setParamPrompt({ sql: sqlToRun, params: uniqueParams, values: initVals });
        return;
      }
    }

    if (
      activeConn?.env === "prod" &&
      /\b(DROP|TRUNCATE|DELETE|ALTER)\b/i.test(sqlToRun) &&
      !window.confirm("PROD Safety Guard: This query may modify or delete production data. Execute?")
    ) {
      return;
    }

    const rawStatements = splitSqlStatements(sqlToRun);
    if (rawStatements.length === 0) return;

    const alreadyHasTx = /^\s*(BEGIN|START\s+TRANSACTION)\b/i.test(rawStatements[0]);
    const beginStmt = activeConn?.kind === "mssql" ? "BEGIN TRANSACTION" : "BEGIN";
    const statements =
      txMode === "auto" || alreadyHasTx
        ? rawStatements
        : txMode === "atomic"
        ? [beginStmt, ...rawStatements, "COMMIT"]
        : [beginStmt, ...rawStatements, "ROLLBACK"];

    const targetTabId = activeTab.id;
    const queryId = crypto.randomUUID();
    setSelectedRowIdx(null);
    setScriptMessages([]);
    updateTab(targetTabId, {
      isRunning: true,
      activeQueryId: queryId,
      error: null,
      columns: [],
      rows: [],
      elapsedMs: null,
      affectedRows: null,
    });

    let currentStmt = sqlToRun;
    let currentStmtIndex = 0;
    try {
      const msgs: ScriptMessage[] = [];
      for (const stmt of statements) {
        currentStmt = stmt;
        currentStmtIndex += 1;
        let stmtRows = 0;
        let stmtAffected: number | null = null;
        let stmtElapsed = 0;

        await executeQueryStream(activeConnId, queryId, stmt, limit, (chunk) => {
          if (chunk.event === "Columns") {
            updateTab(targetTabId, { columns: chunk.data.columns, rows: [] });
          } else if (chunk.event === "Rows") {
            stmtRows += chunk.data.rows.length;
            setTabs((prev) =>
              prev.map((t) =>
                t.id === targetTabId ? { ...t, rows: [...t.rows, ...chunk.data.rows] } : t
              )
            );
          } else if (chunk.event === "Done") {
            stmtElapsed = chunk.data.elapsed_ms;
            stmtAffected = chunk.data.affected_rows;
            updateTab(targetTabId, {
              elapsedMs: chunk.data.elapsed_ms,
              affectedRows: chunk.data.affected_rows,
            });
          }
        });

        msgs.push({
          id: crypto.randomUUID(),
          sql: stmt,
          status: "ok",
          detail:
            stmtAffected !== null
              ? `${stmtAffected} row(s) affected`
              : `${stmtRows} row(s) returned`,
          elapsedMs: stmtElapsed,
        });
      }

      setScriptMessages(msgs);
      updateTab(targetTabId, { isRunning: false, activeQueryId: undefined });
    } catch (err) {
      const rawErr = String(err);
      const stmtPrefix =
        statements.length > 1 && currentStmtIndex > 0
          ? `Statement #${currentStmtIndex} failed:\n`
          : "";
      const hasStatementLine = rawErr.includes("Statement:");
      const stmtSnippet =
        !hasStatementLine && currentStmt.trim()
          ? `\nStatement: ${currentStmt.trim().slice(0, 140)}${currentStmt.trim().length > 140 ? "..." : ""}`
          : "";
      const formattedErr = `${stmtPrefix}${rawErr}${stmtSnippet}`;
      setScriptMessages((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          sql: currentStmt,
          status: "error",
          detail: formattedErr,
          elapsedMs: 0,
        },
      ]);
      updateTab(targetTabId, { isRunning: false, activeQueryId: undefined, error: formattedErr });
    }
  };

  const handleCancelQuery = async () => {
    if (activeTab.activeQueryId) {
      await cancelQuery(activeTab.activeQueryId);
    }
  };

  const handleJumpForeignKey = async (toTable: string, toColumn: string, value: CellValue) => {
    if (!activeConnId) return;
    const quoteIdent = (id: string) =>
      activeConn?.kind === "mysql" ? `\`${id}\`` : activeConn?.kind === "mssql" ? `[${id}]` : `"${id}"`;
    const lit =
      value.type === "Int" || value.type === "Float"
        ? String(value.value)
        : value.type === "Bool"
        ? value.value
          ? "TRUE"
          : "FALSE"
        : `'${formatCellText(value).replace(/'/g, "''")}'`;
    const qualified =
      activeConn?.kind === "postgres" && activeSchema
        ? `${quoteIdent(activeSchema)}.${quoteIdent(toTable)}`
        : quoteIdent(toTable);
    const sql =
      activeConn?.kind === "mssql"
        ? `SELECT TOP 100 * FROM ${qualified} WHERE ${quoteIdent(toColumn)} = ${lit};`
        : `SELECT * FROM ${qualified} WHERE ${quoteIdent(toColumn)} = ${lit} LIMIT 100;`;

    const newTab: QueryTab = {
      ...createTab(tabs.length + 1, sql),
      title: `${toTable} (FK)`,
      sourceTable: toTable,
      isRunning: true,
    };
    setTabs((prev) => [...prev, newTab]);
    setActiveTabId(newTab.id);
    setResultViewTab("results");

    const queryId = crypto.randomUUID();
    try {
      await executeQueryStream(activeConnId, queryId, sql, 100, (chunk) => {
        if (chunk.event === "Columns") {
          updateTab(newTab.id, { columns: chunk.data.columns, rows: [] });
        } else if (chunk.event === "Rows") {
          setTabs((prev) =>
            prev.map((t) =>
              t.id === newTab.id ? { ...t, rows: [...t.rows, ...chunk.data.rows] } : t
            )
          );
        } else if (chunk.event === "Done") {
          updateTab(newTab.id, {
            isRunning: false,
            elapsedMs: chunk.data.elapsed_ms,
            affectedRows: chunk.data.affected_rows,
          });
        }
      });
    } catch (err) {
      updateTab(newTab.id, { isRunning: false, error: String(err) });
    }
  };

  const handleExplainSql = async () => {
    if (!activeConnId) return;
    setResultViewTab("explain");
    setExplaining(true);
    try {
      const report = await explainQuery(activeConnId, activeTab.sql);
      setExplainReport(report);
    } catch (err) {
      updateTab(activeTab.id, { error: String(err) });
    } finally {
      setExplaining(false);
    }
  };

  const handleFormatSql = () => {
    try {
      const formatted = formatSql(activeTab.sql, {
        language:
          activeConn?.kind === "postgres"
            ? "postgresql"
            : activeConn?.kind === "mysql"
            ? "mysql"
            : "sqlite",
        keywordCase: "upper",
      });
      updateTab(activeTab.id, { sql: formatted });
    } catch {
      // Keep original SQL if syntax is incomplete
    }
  };

  const handleSaveSnippet = async () => {
    const title = window.prompt("Save SQL snippet as:", activeTab.title.replace(/\.sql$/, ""));
    if (!title || !title.trim()) return;
    await saveQuerySnippet(title.trim(), activeTab.sql);
  };

  const maskPiiValue = (colName: string, val: string): string => {
    if (!maskPii) return val;
    const lower = colName.toLowerCase();
    const isSensitive =
      /(email|e_mail|phone|mobile|telp|hp|password|passwd|secret|token|api_key|nik|ktp|ssn|card|credit|address|alamat)/.test(
        lower
      );
    if (!isSensitive) return val;
    if (lower.includes("email") && val.includes("@")) {
      const [u, d] = val.split("@");
      return `${u.slice(0, 2)}***@${d}`;
    }
    if (/(password|passwd|secret|token|api_key)/.test(lower)) {
      return "••••••••";
    }
    if (val.length <= 4) return "****";
    return `${val.slice(0, 2)}${"*".repeat(Math.min(6, val.length - 4))}${val.slice(-2)}`;
  };

  const handleExport = async (formatType: "csv" | "json" | "sql" | "md") => {
    if (activeTab.columns.length === 0) return;
    const baseName = activeTab.title.replace(/\.sql$/, "");
    if (formatType === "csv") {
      const escapeCsv = (val: string) =>
        /[",\n]/.test(val) ? `"${val.replace(/"/g, '""')}"` : val;
      const header = activeTab.columns.map((c) => escapeCsv(c.name)).join(",");
      const body = activeTab.rows
        .map((row) =>
          row
            .map((cell, i) =>
              cell.type === "Null"
                ? ""
                : escapeCsv(maskPiiValue(activeTab.columns[i]?.name ?? "", formatCellText(cell)))
            )
            .join(",")
        )
        .join("\n");
      await exportResultToFile(`${baseName}.csv`, "csv", `${header}\n${body}`);
    } else if (formatType === "json") {
      const data = activeTab.rows.map((row) => {
        const obj: Record<string, string | number | boolean | null> = {};
        activeTab.columns.forEach((col, i) => {
          const cell = row[i];
          if (!cell || cell.type === "Null") obj[col.name] = null;
          else if (cell.type === "Bool" || cell.type === "Int" || cell.type === "Float") {
            obj[col.name] = maskPii
              ? maskPiiValue(col.name, String(cell.value))
              : cell.value;
          } else {
            obj[col.name] = maskPiiValue(col.name, formatCellText(cell));
          }
        });
        return obj;
      });
      await exportResultToFile(`${baseName}.json`, "json", JSON.stringify(data, null, 2));
    } else if (formatType === "sql") {
      const q = activeConn?.kind === "mysql" ? "`" : '"';
      const tbl = activeTab.sourceTable || baseName;
      const colsStr = activeTab.columns.map((c) => `${q}${c.name}${q}`).join(", ");
      const stmts = activeTab.rows.map((row) => {
        const vals = row
          .map((cell, i) => {
            if (cell.type === "Null") return "NULL";
            const colName = activeTab.columns[i]?.name ?? "";
            const raw = formatCellText(cell);
            const masked = maskPiiValue(colName, raw);
            if (masked === raw && (cell.type === "Int" || cell.type === "Float" || cell.type === "Bool"))
              return String(cell.value);
            return `'${masked.replace(/'/g, "''")}'`;
          })
          .join(", ");
        return `INSERT INTO ${q}${tbl}${q} (${colsStr}) VALUES (${vals});`;
      });
      await exportResultToFile(`${baseName}.sql`, "sql", stmts.join("\n"));
    } else {
      const header = `| ${activeTab.columns.map((c) => c.name).join(" | ")} |`;
      const sep = `| ${activeTab.columns.map(() => "---").join(" | ")} |`;
      const body = activeTab.rows
        .map(
          (row) =>
            `| ${row
              .map((cell, i) =>
                cell.type === "Null"
                  ? "_NULL_"
                  : maskPiiValue(activeTab.columns[i]?.name ?? "", formatCellText(cell)).replace(/\|/g, "\\|")
              )
              .join(" | ")} |`
        )
        .join("\n");
      await exportResultToFile(`${baseName}.md`, "md", `${header}\n${sep}\n${body}`);
    }
  };

  const buildTableSelectSql = (
    tableName: string,
    filterClause: string,
    orderCol: string | null,
    orderDir: "asc" | "desc"
  ) => {
    const q = activeConn?.kind === "mysql" ? "`" : '"';
    const tableRef =
      activeConn?.kind === "sqlite"
        ? `${q}${tableName}${q}`
        : `${q}${activeSchema}${q}.${q}${tableName}${q}`;
    const wherePart = filterClause.trim() ? ` WHERE ${filterClause.trim()}` : "";
    const orderPart = orderCol ? ` ORDER BY ${q}${orderCol}${q} ${orderDir.toUpperCase()}` : "";
    return `SELECT * FROM ${tableRef}${wherePart}${orderPart} LIMIT ${limit};`;
  };

  const handleOpenTable = async (tableName: string) => {
    if (!activeConnId) return;
    setPendingEdits([]);
    setWhereFilter("");
    setSortCol(null);
    setResultViewTab("results");
    const [cols, indexes, ddl] = await Promise.all([
      getTableColumns(activeConnId, activeSchema, tableName),
      listIndexes(activeConnId, activeSchema, tableName).catch(() => []),
      getTableDdl(activeConnId, activeSchema, tableName).catch(() => ""),
    ]);
    setSchemaAutocomplete((prev) => ({
      ...prev,
      [tableName]: cols.map((c) => c.name),
    }));
    const sql = buildTableSelectSql(tableName, "", null, "asc");
    updateTab(activeTab.id, {
      sql,
      title: tableName,
      sourceTable: tableName,
      tableColumns: cols,
      tableIndexes: indexes,
      tableDdl: ddl,
    });
    await handleRunSql(sql, true);
  };

  const handleApplyTableFilter = async (nextFilter = whereFilter, nextSortCol = sortCol, nextSortDir = sortDir) => {
    if (!activeTab.sourceTable) return;
    const sql = buildTableSelectSql(activeTab.sourceTable, nextFilter, nextSortCol, nextSortDir);
    updateTab(activeTab.id, { sql });
    await handleRunSql(sql, true);
  };

  const handleSortColumn = async (colName: string) => {
    if (!activeTab.sourceTable) return;
    const nextDir: "asc" | "desc" =
      sortCol === colName && sortDir === "asc" ? "desc" : "asc";
    setSortCol(colName);
    setSortDir(nextDir);
    await handleApplyTableFilter(whereFilter, colName, nextDir);
  };

  const handleStageEdit = (edit: PendingCellEdit) => {
    setPendingEdits((prev) => {
      const filtered = prev.filter(
        (e) => !(e.rowIdx === edit.rowIdx && e.colIdx === edit.colIdx)
      );
      return [...filtered, edit];
    });
  };

  const buildUpdateStatements = (): string[] => {
    if (!activeTab.sourceTable || pendingEdits.length === 0) return [];
    const q = activeConn?.kind === "mysql" ? "`" : '"';
    const tableRef =
      activeConn?.kind === "sqlite"
        ? `${q}${activeTab.sourceTable}${q}`
        : `${q}${activeSchema}${q}.${q}${activeTab.sourceTable}${q}`;
    const pkCol =
      activeTab.tableColumns?.find((c) => c.is_primary_key)?.name ??
      activeTab.columns[0]?.name;
    const pkIdx = activeTab.columns.findIndex((c) => c.name === pkCol);

    const escapeSqlVal = (val: string) =>
      val.toUpperCase() === "NULL" ? "NULL" : `'${val.replace(/'/g, "''")}'`;

    return pendingEdits.map((edit) => {
      const row = activeTab.rows[edit.rowIdx];
      const pkCell = pkIdx >= 0 ? row?.[pkIdx] : undefined;
      const whereVal =
        pkCell && pkCell.type !== "Null"
          ? pkCell.type === "Int" || pkCell.type === "Float"
            ? String(pkCell.value)
            : `'${formatCellText(pkCell).replace(/'/g, "''")}'`
          : "NULL";
      return `UPDATE ${tableRef} SET ${q}${edit.columnName}${q} = ${escapeSqlVal(
        edit.newValue
      )} WHERE ${q}${pkCol}${q} = ${whereVal};`;
    });
  };

  const handleCommitEdits = async () => {
    const stmts = buildUpdateStatements();
    if (stmts.length === 0 || !activeConnId) return;
    if (
      activeConn?.env === "prod" &&
      !window.confirm(`PROD Safety Guard: Commit ${stmts.length} UPDATE statement(s) to production?`)
    ) {
      return;
    }
    for (const stmt of stmts) {
      await executeQueryStream(activeConnId, crypto.randomUUID(), stmt, 1, () => {});
    }
    setPendingEdits([]);
    setShowSqlPreview(false);
    await handleRunSql(activeTab.sql);
  };

  const filteredTables = useMemo(
    () =>
      tables.filter((t) =>
        t.name.toLowerCase().includes(tableFilter.trim().toLowerCase())
      ),
    [tables, tableFilter]
  );

  const selectedRowJson = useMemo(() => {
    if (selectedRowIdx === null || !activeTab.rows[selectedRowIdx]) return null;
    const obj: Record<string, string | number | boolean | null> = {};
    activeTab.columns.forEach((col, i) => {
      const cell = activeTab.rows[selectedRowIdx][i];
      if (!cell || cell.type === "Null") obj[col.name] = null;
      else if (cell.type === "Bool" || cell.type === "Int" || cell.type === "Float")
        obj[col.name] = cell.value;
      else obj[col.name] = formatCellText(cell);
    });
    return JSON.stringify(obj, null, 2);
  }, [selectedRowIdx, activeTab]);

  const envBadgeColor =
    activeConn?.env === "prod"
      ? "bg-red-500/15 text-red-400 border-red-500/30"
      : activeConn?.env === "staging"
      ? "bg-amber-500/15 text-amber-400 border-amber-500/30"
      : "bg-emerald-500/15 text-emerald-400 border-emerald-500/30";

  const topGuardBorder =
    activeConn?.env === "prod"
      ? "border-t-2 border-t-red-500"
      : activeConn?.env === "staging"
      ? "border-t-2 border-t-amber-500"
      : "";

  return (
    <div className={`h-screen w-screen flex flex-col bg-zinc-950 text-zinc-100 overflow-hidden select-none ${topGuardBorder}`}>
      {showSplash && <SplashScreen onDone={() => setShowSplash(false)} />}
      {/* Top Bar */}
      <header className="h-10 px-3 border-b border-zinc-800 bg-zinc-900/90 flex items-center justify-between text-xs shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <button
            onClick={() => setShowSidebar((v) => !v)}
            className="p-1.5 rounded-md hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 cursor-pointer"
            title="Toggle Sidebar (Ctrl+B)"
          >
            <PanelLeft className="w-4 h-4" />
          </button>
          <span className="px-2 py-0.5 rounded-md bg-zinc-800 font-bold tracking-wider text-[11px] text-zinc-100">
            LDBM
          </span>
          {activeConn ? (
            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-zinc-950 border border-zinc-800">
              <Database className="w-3 h-3 text-sky-400" />
              <span className="font-medium truncate">{activeConn.name}</span>
              {activeSchema && (
                <span className="text-zinc-500 hidden sm:inline">/ {activeSchema}</span>
              )}
              {activeTab.sourceTable && (
                <span className="text-zinc-400 font-mono-code text-[11px] hidden md:inline">
                  / {activeTab.sourceTable}
                </span>
              )}
              <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-semibold border uppercase ${envBadgeColor}`}>
                {activeConn.env}
              </span>
              <button
                onClick={() => handleReconnect(activeConn)}
                className="ml-0.5 text-zinc-400 hover:text-sky-400 cursor-pointer"
                title="Reconnect"
              >
                <RotateCw className="w-3 h-3" />
              </button>
            </div>
          ) : (
            <span className="text-zinc-500">No connection selected</span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {connections.length >= 2 && (
            <button
              onClick={() => setShowSchemaDiff(true)}
              className="px-2.5 py-1 rounded-full bg-zinc-950 border border-zinc-800 text-zinc-300 hover:text-sky-400 flex items-center gap-1 cursor-pointer"
              title="Compare Schemas between Connections"
            >
              <GitCompare className="w-3.5 h-3.5" />
              <span>Schema Diff</span>
            </button>
          )}
          <button
            onClick={() => setIsDark((v) => !v)}
            className="p-1.5 rounded-md hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 cursor-pointer"
            title="Toggle Dark/Light Theme"
          >
            {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
          <button
            onClick={() => setShowCmdPalette(true)}
            className="px-3 py-1 rounded-full bg-zinc-950 border border-zinc-800 text-zinc-400 hover:text-zinc-200 flex items-center gap-1.5 cursor-pointer"
          >
            <Command className="w-3 h-3" />
            <span>Command Palette</span>
            <span className="font-mono-code text-[10px] text-zinc-500">Ctrl+K</span>
          </button>
          <button
            onClick={() => setShowShortcuts(true)}
            className="p-1.5 rounded-md hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 cursor-pointer"
            title="Keyboard Shortcuts (F1 or ?)"
          >
            <HelpCircle className="w-4 h-4" />
          </button>
          <button
            onClick={() => setShowInspector((v) => !v)}
            className="p-1.5 rounded-md hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 cursor-pointer"
            title="Toggle Row Inspector"
          >
            <PanelRight className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Main 3-Pane Body */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Left Sidebar */}
        {showSidebar && (
          <aside
            style={{ width: `${sidebarWidth}px` }}
            className="relative shrink-0 border-r border-zinc-800 bg-zinc-900/50 flex flex-col min-h-0"
          >
            <div
              onMouseDown={(e) => {
                e.preventDefault();
                startResizeSidebar(e.clientX);
              }}
              onDoubleClick={() => setSidebarWidth(240)}
              title="Drag to resize sidebar (double-click to reset)"
              className="absolute right-0 top-0 bottom-0 w-1 cursor-col-resize hover:bg-sky-500/60 z-20"
            />
            <div className="p-2 border-b border-zinc-800 flex items-center justify-between text-xs">
              <span className="font-semibold text-zinc-400 uppercase tracking-wider text-[11px]">
                Connections
              </span>
              <button
                onClick={() => {
                  setEditingConn(null);
                  setShowConnModal(true);
                }}
                className="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-400 hover:bg-sky-500/25 flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3 h-3" /> New
              </button>
            </div>

            {/* Connection List */}
            <div className="max-h-40 overflow-y-auto p-1.5 space-y-0.5 border-b border-zinc-800 text-xs">
              {connections.length === 0 ? (
                <div className="px-2 py-2 text-zinc-500 text-center">
                  Click <b>+ New</b> to connect SQLite, PostgreSQL, or MySQL.
                </div>
              ) : (
                connections.map((conn) => (
                  <div
                    key={conn.id}
                    onClick={() => handleConnect(conn)}
                    className={`group w-full text-left px-2 py-1 rounded flex items-center justify-between cursor-pointer ${
                      conn.id === activeConnId
                        ? "bg-sky-500/15 text-sky-300 font-medium"
                        : "hover:bg-zinc-800/70 text-zinc-300"
                    }`}
                  >
                    <span className="truncate flex items-center gap-1.5 min-w-0">
                      <span
                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                          conn.env === "prod"
                            ? "bg-red-500"
                            : conn.env === "staging"
                            ? "bg-amber-500"
                            : "bg-emerald-500"
                        }`}
                      />
                      <span className="truncate">{conn.name}</span>
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      <span className="text-[10px] text-zinc-500 uppercase group-hover:hidden">
                        {conn.kind}
                      </span>
                      <div className="hidden group-hover:flex items-center gap-1 text-zinc-400">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleReconnect(conn);
                          }}
                          className="hover:text-sky-400 cursor-pointer"
                          title="Reconnect"
                        >
                          <RotateCw className="w-3 h-3" />
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditingConn(conn);
                            setShowConnModal(true);
                          }}
                          className="hover:text-amber-400 cursor-pointer"
                          title="Edit Config"
                        >
                          <Pencil className="w-3 h-3" />
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDuplicateConnection(conn);
                          }}
                          className="hover:text-zinc-200 cursor-pointer"
                          title="Duplicate"
                        >
                          <Copy className="w-3 h-3" />
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            if (window.confirm(`Delete connection '${conn.name}'?`)) {
                              handleDeleteConnection(conn.id);
                            }
                          }}
                          className="hover:text-red-400 cursor-pointer"
                          title="Delete"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Schema Tree Filter */}
            <div className="p-2 border-b border-zinc-800 flex items-center gap-1.5">
              <div className="relative flex-1">
                <Search className="w-3 h-3 text-zinc-500 absolute left-2 top-2" />
                <input
                  ref={filterInputRef}
                  value={tableFilter}
                  onChange={(e) => setTableFilter(e.target.value)}
                  placeholder="Filter tables (Ctrl+P)"
                  className="w-full pl-6 pr-2 py-1 text-xs rounded bg-zinc-950 border border-zinc-800 focus:outline-none focus:border-sky-500"
                />
              </div>
              <button
                onClick={handleRefreshSchema}
                className="p-1 rounded hover:bg-zinc-800 text-zinc-400 cursor-pointer"
                title="Refresh Schema"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
              {activeConnId && (
                <button
                  onClick={() => setShowErdModal(true)}
                  className="p-1 rounded hover:bg-zinc-800 text-sky-400 cursor-pointer"
                  title="Open Lightweight ERD Viewer"
                >
                  <Network className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Lazy Tables List */}
            <div className="flex-1 overflow-y-auto p-1.5 text-xs space-y-0.5">
              {schemas.length > 1 && (
                <select
                  value={activeSchema}
                  onChange={async (e) => {
                    const nextSchema = e.target.value;
                    setActiveSchema(nextSchema);
                    if (activeConnId) {
                      setTables(await listTables(activeConnId, nextSchema));
                    }
                  }}
                  className="w-full mb-1.5 px-2 py-1 rounded bg-zinc-950 border border-zinc-800 text-zinc-300"
                >
                  {schemas.map((s) => (
                    <option key={s} value={s}>
                      Schema: {s}
                    </option>
                  ))}
                </select>
              )}
              {filteredTables.map((t) => (
                <button
                  key={t.name}
                  onClick={() => handleOpenTable(t.name)}
                  className="w-full text-left px-2 py-1 rounded hover:bg-zinc-800/80 text-zinc-300 flex items-center gap-1.5 cursor-pointer"
                >
                  <Table2 className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                  <span className="truncate">{t.name}</span>
                </button>
              ))}
            </div>

            {/* Local SQL Workspace Folder */}
            <div className="border-t border-zinc-800 p-1.5 text-xs">
              <div className="flex items-center justify-between px-1 mb-1">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                  SQL Folder
                </span>
                <button
                  onClick={() => workspaceInputRef.current?.click()}
                  className="px-1.5 py-0.5 rounded hover:bg-zinc-800 text-zinc-300 flex items-center gap-1 text-[11px] cursor-pointer"
                  title="Open local folder of .sql files"
                >
                  <FolderOpen className="w-3 h-3 text-sky-400" /> Open
                </button>
                <input
                  ref={workspaceInputRef}
                  type="file"
                  multiple
                  accept=".sql"
                  {...({ webkitdirectory: "", directory: "" } as React.InputHTMLAttributes<HTMLInputElement>)}
                  className="hidden"
                  onChange={async (e) => {
                    const files = Array.from(e.target.files ?? []).filter((f) =>
                      f.name.toLowerCase().endsWith(".sql")
                    );
                    const loaded = await Promise.all(
                      files.slice(0, 100).map(async (f) => ({
                        name: f.webkitRelativePath || f.name,
                        content: await f.text(),
                      }))
                    );
                    setWorkspaceFiles(loaded);
                  }}
                />
              </div>
              {workspaceFiles.length > 0 && (
                <div className="max-h-28 overflow-y-auto space-y-0.5">
                  {workspaceFiles.map((wf) => (
                    <button
                      key={wf.name}
                      onClick={() => {
                        const t = createTab(tabs.length + 1, wf.content);
                        t.title = wf.name.split("/").pop() ?? wf.name;
                        setTabs((prev) => [...prev, t]);
                        setActiveTabId(t.id);
                      }}
                      className="w-full text-left px-2 py-1 rounded hover:bg-zinc-800 text-zinc-300 truncate text-[11px] font-mono-code cursor-pointer"
                      title={wf.name}
                    >
                      {wf.name}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </aside>
        )}

        {/* Center Workspace */}
        <main className="flex-1 flex flex-col min-w-0 min-h-0">
          {/* Tab Strip */}
          <div className="h-8 px-1 border-b border-zinc-800 bg-zinc-900/60 flex items-center gap-1 text-xs overflow-x-auto shrink-0">
            {tabs.map((tab) => (
              <div
                key={tab.id}
                onClick={() => setActiveTabId(tab.id)}
                className={`h-7 px-2.5 rounded-t flex items-center gap-2 cursor-pointer border-t border-x ${
                  tab.id === activeTab.id
                    ? "bg-zinc-950 border-zinc-800 text-zinc-100 font-medium"
                    : "bg-transparent border-transparent text-zinc-500 hover:text-zinc-300"
                }`}
              >
                <span className="truncate max-w-[140px]">{tab.title}</span>
                {tabs.length > 1 && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleCloseTab(tab.id);
                    }}
                    className="hover:text-zinc-100"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            ))}
            <button
              onClick={() => handleNewTab()}
              className="p-1 text-zinc-500 hover:text-zinc-200 cursor-pointer"
              title="New SQL Tab (Ctrl+T)"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* SQL Toolbar */}
          <div className="px-3 py-1.5 border-b border-zinc-800 bg-zinc-900/40 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
            <div className="flex items-center gap-1.5">
              {activeTab.isRunning ? (
                <button
                  onClick={handleCancelQuery}
                  className="px-2.5 py-1 rounded bg-red-500 text-zinc-950 font-semibold hover:bg-red-400 flex items-center gap-1.5 cursor-pointer"
                >
                  <Square className="w-3 h-3 fill-current" />
                  Cancel
                </button>
              ) : (
                <button
                  onClick={() => handleRunSql(activeTab.sql)}
                  className="px-2.5 py-1 rounded bg-sky-500 text-zinc-950 font-semibold hover:bg-sky-400 flex items-center gap-1.5 cursor-pointer"
                >
                  <Play className="w-3 h-3 fill-current" />
                  Run (Ctrl+↵)
                </button>
              )}
              <button
                onClick={handleExplainSql}
                disabled={explaining}
                className="px-2 py-1 rounded border border-zinc-800 hover:bg-zinc-800 text-amber-300 flex items-center gap-1 cursor-pointer disabled:opacity-50"
                title="Explain Query & Index Advisor"
              >
                <Zap className="w-3 h-3" /> Explain
              </button>
              <button
                onClick={handleFormatSql}
                className="px-2 py-1 rounded border border-zinc-800 hover:bg-zinc-800 text-zinc-300 flex items-center gap-1 cursor-pointer"
                title="Format SQL (Shift+Alt+F)"
              >
                <Wand2 className="w-3 h-3" /> Format
              </button>
              <button
                onClick={() => setShowHistoryModal(true)}
                className="px-2 py-1 rounded border border-zinc-800 hover:bg-zinc-800 text-zinc-300 flex items-center gap-1 cursor-pointer"
                title="Query History & Saved Snippets"
              >
                <Clock className="w-3 h-3" /> History
              </button>
              <button
                onClick={handleSaveSnippet}
                className="px-2 py-1 rounded border border-zinc-800 hover:bg-zinc-800 text-zinc-300 flex items-center gap-1 cursor-pointer"
                title="Save SQL Snippet"
              >
                <BookmarkPlus className="w-3 h-3" /> Save
              </button>
              <select
                value=""
                onChange={(e) => {
                  applySqlTemplate(e.target.value);
                  e.target.value = "";
                }}
                className="px-2 py-1 rounded bg-zinc-950 border border-zinc-800 text-zinc-300 cursor-pointer"
                title="Insert SQL Query Template"
              >
                <option value="">Templates…</option>
                <option value="count_group">COUNT(*) GROUP BY</option>
                <option value="duplicates">Find Duplicates</option>
                <option value="null_check">NULL Check</option>
                <option value="top_10">TOP 10 Rows</option>
              </select>
              {activeTab.elapsedMs !== null && (
                <span className="font-mono-code text-zinc-400 ml-1">
                  {activeTab.rows.length} rows • {activeTab.elapsedMs} ms
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 text-zinc-400">
              {activeTab.sourceTable && (
                <>
                  <button
                    onClick={() => setShowImportCsv(true)}
                    className="px-2 py-0.5 rounded border border-sky-500/30 bg-sky-500/10 hover:bg-sky-500/20 text-sky-400 flex items-center gap-1 cursor-pointer"
                  >
                    <Upload className="w-3 h-3" /> Import CSV
                  </button>
                  <button
                    onClick={() => setShowMockData(true)}
                    className="px-2 py-0.5 rounded border border-amber-500/30 bg-amber-500/10 hover:bg-amber-500/20 text-amber-400 flex items-center gap-1 cursor-pointer"
                    title="Generate Mock Data Rows"
                  >
                    <Sparkles className="w-3 h-3" /> Seed
                  </button>
                </>
              )}
              {activeTab.columns.length > 0 && (
                <>
                  <button
                    onClick={() => setMaskPii((v) => !v)}
                    className={`px-2 py-0.5 rounded border flex items-center gap-1 cursor-pointer ${
                      maskPii
                        ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-300"
                        : "border-zinc-800 hover:bg-zinc-800 text-zinc-400"
                    }`}
                    title="Mask sensitive PII columns (email, phone, token, password, etc.) during export"
                  >
                    <ShieldCheck className="w-3 h-3" /> Mask PII
                  </button>
                  <button
                    onClick={() => setShowCloneModal(true)}
                    className="px-2 py-0.5 rounded border border-sky-500/30 bg-sky-500/10 hover:bg-sky-500/20 text-sky-300 flex items-center gap-1 cursor-pointer"
                    title="Clone result rows into another database connection"
                  >
                    <ArrowRightLeft className="w-3 h-3" /> Clone to DB
                  </button>
                  <button
                    onClick={() => handleExport("csv")}
                    className="px-2 py-0.5 rounded border border-zinc-800 hover:bg-zinc-800 text-zinc-300 flex items-center gap-1 cursor-pointer"
                  >
                    <Download className="w-3 h-3" /> CSV
                  </button>
                  <button
                    onClick={() => handleExport("json")}
                    className="px-2 py-0.5 rounded border border-zinc-800 hover:bg-zinc-800 text-zinc-300 flex items-center gap-1 cursor-pointer"
                  >
                    <Download className="w-3 h-3" /> JSON
                  </button>
                  <button
                    onClick={() => handleExport("sql")}
                    className="px-2 py-0.5 rounded border border-zinc-800 hover:bg-zinc-800 text-zinc-300 flex items-center gap-1 cursor-pointer"
                  >
                    <Download className="w-3 h-3" /> SQL
                  </button>
                  <button
                    onClick={() => handleExport("md")}
                    className="px-2 py-0.5 rounded border border-zinc-800 hover:bg-zinc-800 text-zinc-300 flex items-center gap-1 cursor-pointer"
                  >
                    <Download className="w-3 h-3" /> MD
                  </button>
                </>
              )}
              <span>Tx:</span>
              <select
                value={txMode}
                onChange={(e) => setTxMode(e.target.value as "auto" | "atomic" | "dryrun")}
                className={`px-1.5 py-0.5 rounded bg-zinc-950 border ${
                  txMode === "dryrun"
                    ? "border-amber-500/50 text-amber-300"
                    : txMode === "atomic"
                    ? "border-sky-500/50 text-sky-300"
                    : "border-zinc-800 text-zinc-200"
                }`}
                title="Transaction Mode: Auto-commit, Atomic Tx (BEGIN/COMMIT), or Dry Run (BEGIN/ROLLBACK)"
              >
                <option value="auto">Auto</option>
                <option value="atomic">Atomic Tx</option>
                <option value="dryrun">Dry Run (Rollback)</option>
              </select>
              <span>Limit:</span>
              <select
                value={limit}
                onChange={(e) => setLimit(Number(e.target.value))}
                className="px-1.5 py-0.5 rounded bg-zinc-950 border border-zinc-800 text-zinc-200"
              >
                <option value={500}>500</option>
                <option value={1000}>1,000</option>
                <option value={5000}>5,000</option>
                <option value={50000}>50,000</option>
              </select>
            </div>
          </div>

          {/* Split Editor + Result Grid */}
          <div className="flex-1 flex flex-col min-h-0">
            <div style={{ height: `${editorHeight}px` }} className="shrink-0">
              <SqlEditor
                value={activeTab.sql}
                onChange={(sql) => updateTab(activeTab.id, { sql })}
                onExecute={handleRunSql}
                onFormat={handleFormatSql}
                dialect={activeConn?.kind ?? "sqlite"}
                schemaTables={schemaAutocomplete}
                defaultTable={queriedTables[0] ?? activeTab.sourceTable}
                isDark={isDark}
                errorLine={errorLoc?.line ?? null}
                jumpToLocation={jumpToLoc}
              />
            </div>

            {/* Draggable Editor/Result Splitter */}
            <div
              onMouseDown={(e) => {
                e.preventDefault();
                startResizeEditor(e.clientY);
              }}
              onDoubleClick={() => setEditorHeight(176)}
              title="Drag to resize SQL Editor & Result height (double-click to reset)"
              className="h-1.5 shrink-0 border-y border-zinc-800 bg-zinc-900/60 hover:bg-sky-500/40 cursor-row-resize flex items-center justify-center group transition-colors"
            >
              <div className="w-10 h-0.5 rounded bg-zinc-700 group-hover:bg-sky-300" />
            </div>

            {activeTab.error && (
              <div className="px-3 py-2 bg-red-500/10 border-b border-red-500/30 text-red-400 text-xs font-mono-code flex items-start justify-between gap-3 max-h-40 overflow-y-auto">
                <div className="whitespace-pre-wrap leading-relaxed select-text flex-1">
                  {activeTab.error}
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {errorLoc && (
                    <button
                      onClick={() =>
                        setJumpToLoc({
                          line: errorLoc.line,
                          col: errorLoc.col,
                          nonce: Date.now(),
                        })
                      }
                      className="px-2 py-0.5 rounded bg-red-500/20 hover:bg-red-500/30 border border-red-500/40 text-red-200 text-[11px] font-sans cursor-pointer"
                      title={`Jump cursor to Line ${errorLoc.line}, Col ${errorLoc.col}`}
                    >
                      Jump to Line {errorLoc.line}:{errorLoc.col}
                    </button>
                  )}
                  <button
                    onClick={() => updateTab(activeTab.id, { error: null })}
                    className="p-0.5 rounded hover:bg-red-500/20 text-red-400/80 hover:text-red-300 shrink-0 cursor-pointer"
                    title="Dismiss error"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

            {activeTab.affectedRows !== null && activeTab.columns.length === 0 && (
              <div className="px-3 py-2 bg-emerald-500/10 border-b border-emerald-500/30 text-emerald-400 text-xs font-mono-code">
                Query OK — {activeTab.affectedRows} row(s) affected ({activeTab.elapsedMs} ms)
              </div>
            )}

            {pendingEdits.length > 0 && (
              <div className="px-3 py-1.5 bg-amber-500/10 border-b border-amber-500/30 flex items-center justify-between text-xs">
                <span className="text-amber-300 font-medium">
                  {pendingEdits.length} pending inline edit(s)
                </span>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setShowSqlPreview(true)}
                    className="px-2 py-0.5 rounded border border-amber-500/40 text-amber-300 hover:bg-amber-500/20 cursor-pointer"
                  >
                    Preview SQL
                  </button>
                  <button
                    onClick={() => setPendingEdits([])}
                    className="px-2 py-0.5 rounded border border-zinc-700 text-zinc-300 hover:bg-zinc-800 cursor-pointer"
                  >
                    Discard
                  </button>
                  <button
                    onClick={handleCommitEdits}
                    className="px-2.5 py-0.5 rounded bg-amber-500 text-zinc-950 font-semibold hover:bg-amber-400 cursor-pointer"
                  >
                    Commit
                  </button>
                </div>
              </div>
            )}

            <div className="px-3 py-1 border-b border-zinc-800 bg-zinc-900/30 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
              <div className="flex items-center gap-1">
                <button
                  onClick={() => setResultViewTab("results")}
                  className={`px-2.5 py-0.5 rounded cursor-pointer ${
                    resultViewTab === "results"
                      ? "bg-zinc-800 text-zinc-100 font-medium"
                      : "text-zinc-500 hover:text-zinc-300"
                  }`}
                >
                  Results
                </button>
                <button
                  onClick={() => setResultViewTab("messages")}
                  className={`px-2.5 py-0.5 rounded cursor-pointer ${
                    resultViewTab === "messages"
                      ? "bg-zinc-800 text-emerald-400 font-medium"
                      : "text-zinc-500 hover:text-zinc-300"
                  }`}
                >
                  Messages {scriptMessages.length > 0 ? `(${scriptMessages.length})` : ""}
                </button>
                <button
                  onClick={() => setResultViewTab("explain")}
                  className={`px-2.5 py-0.5 rounded flex items-center gap-1 cursor-pointer ${
                    resultViewTab === "explain"
                      ? "bg-zinc-800 text-amber-300 font-medium"
                      : "text-zinc-500 hover:text-zinc-300"
                  }`}
                >
                  <Zap className="w-3 h-3" /> Explain
                </button>
                <button
                  onClick={() => setResultViewTab("chart")}
                  className={`px-2.5 py-0.5 rounded flex items-center gap-1 cursor-pointer ${
                    resultViewTab === "chart"
                      ? "bg-zinc-800 text-sky-400 font-medium"
                      : "text-zinc-500 hover:text-zinc-300"
                  }`}
                >
                  <BarChart3 className="w-3 h-3" /> Chart
                </button>
                <button
                  onClick={() => setResultViewTab("diff")}
                  className={`px-2.5 py-0.5 rounded flex items-center gap-1 cursor-pointer ${
                    resultViewTab === "diff"
                      ? "bg-zinc-800 text-emerald-400 font-medium"
                      : "text-zinc-500 hover:text-zinc-300"
                  }`}
                >
                  <GitCompare className="w-3 h-3" /> Compare
                </button>
              </div>
              <div className="flex items-center gap-2">
                {resultViewTab === "results" && activeTab.rows.length > 0 && (
                  <div className="relative">
                    <Search className="w-3 h-3 text-zinc-500 absolute left-2 top-1.5" />
                    <input
                      value={gridSearch}
                      onChange={(e) => setGridSearch(e.target.value)}
                      placeholder="Quick find in grid..."
                      className="pl-6 pr-2 py-0.5 w-40 rounded bg-zinc-950 border border-zinc-800 text-[11px] text-zinc-200 focus:outline-none focus:border-sky-500"
                    />
                  </div>
                )}
                {activeTab.sourceTable && resultViewTab === "results" && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      handleApplyTableFilter();
                    }}
                    className="flex items-center gap-1.5 flex-1 max-w-md"
                  >
                    <span className="font-mono-code text-[11px] text-zinc-500">WHERE</span>
                    <input
                      value={whereFilter}
                      onChange={(e) => setWhereFilter(e.target.value)}
                      placeholder="e.g. id > 10 AND status = 'active'"
                      className="flex-1 px-2 py-0.5 rounded bg-zinc-950 border border-zinc-800 font-mono-code text-[11px] text-zinc-200 focus:outline-none focus:border-sky-500"
                    />
                    <button
                      type="submit"
                      className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 cursor-pointer"
                    >
                      Filter
                    </button>
                  </form>
                )}
              </div>
            </div>

            <div className="flex-1 min-h-0">
              {resultViewTab === "results" ? (
                <ResultGrid
                  columns={activeTab.columns}
                  rows={filteredGridRows}
                  selectedRowIdx={selectedRowIdx}
                  onSelectRow={setSelectedRowIdx}
                  editable={Boolean(activeTab.sourceTable)}
                  sourceTable={activeTab.sourceTable}
                  pendingEdits={pendingEdits}
                  onStageEdit={handleStageEdit}
                  sortCol={sortCol}
                  sortDir={sortDir}
                  onSortColumn={activeTab.sourceTable ? handleSortColumn : undefined}
                  foreignKeys={relations}
                  onJumpForeignKey={handleJumpForeignKey}
                  onProfileColumn={setProfileColIdx}
                />
              ) : resultViewTab === "messages" ? (
                <div className="h-full overflow-y-auto p-3 space-y-1.5 text-xs font-mono-code">
                  {scriptMessages.length === 0 ? (
                    <div className="text-zinc-500 text-center py-8 font-sans">
                      Execute a query or multi-statement script to see per-statement messages.
                    </div>
                  ) : (
                    scriptMessages.map((m, idx) => (
                      <div
                        key={m.id}
                        className={`p-2 rounded border ${
                          m.status === "ok"
                            ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-300"
                            : "bg-red-500/10 border-red-500/30 text-red-400"
                        }`}
                      >
                        <div className="flex justify-between">
                          <span>
                            #{idx + 1} • {m.detail}
                          </span>
                          <span>{m.elapsedMs} ms</span>
                        </div>
                        <div className="text-[11px] text-zinc-400 truncate mt-0.5">{m.sql}</div>
                      </div>
                    ))
                  )}
                </div>
              ) : resultViewTab === "explain" ? (
                <ExplainView
                  report={explainReport}
                  loading={explaining}
                  onOpenIndexSql={(idxSql) => {
                    const t = createTab(tabs.length + 1, idxSql);
                    t.title = "create_index.sql";
                    setTabs((prev) => [...prev, t]);
                    setActiveTabId(t.id);
                  }}
                />
              ) : resultViewTab === "chart" ? (
                <ResultChart columns={activeTab.columns} rows={activeTab.rows} />
              ) : (
                <ResultDiffView
                  activeTab={activeTab}
                  otherTabs={tabs.filter((t) => t.id !== activeTab.id && t.columns.length > 0)}
                  selectedOtherId={compareTabId}
                  onSelectOtherId={setCompareTabId}
                />
              )}
            </div>
          </div>
        </main>

        {/* Right Inspector (Row JSON / Structure / Indexes / DDL) */}
        {showInspector && (
          <aside
            style={{ width: `${inspectorWidth}px` }}
            className="relative shrink-0 border-l border-zinc-800 bg-zinc-900/50 flex flex-col min-h-0"
          >
            <div
              onMouseDown={(e) => {
                e.preventDefault();
                startResizeInspector(e.clientX);
              }}
              onDoubleClick={() => setInspectorWidth(288)}
              title="Drag to resize inspector (double-click to reset)"
              className="absolute left-0 top-0 bottom-0 w-1 cursor-col-resize hover:bg-sky-500/60 z-20"
            />
            <div className="h-8 px-1.5 border-b border-zinc-800 flex items-center gap-0.5 text-[11px] font-semibold overflow-x-auto">
              {(["json", "structure", "indexes", "ddl"] as const).map((tabKey) => (
                <button
                  key={tabKey}
                  onClick={() => setInspectorTab(tabKey)}
                  className={`px-2 py-1 rounded cursor-pointer capitalize shrink-0 ${
                    inspectorTab === tabKey
                      ? "bg-zinc-800 text-zinc-100"
                      : "text-zinc-500 hover:text-zinc-300"
                  }`}
                >
                  {tabKey === "json" ? "Row JSON" : tabKey === "ddl" ? "DDL" : tabKey}
                </button>
              ))}
            </div>
            {inspectorTab === "json" ? (
              <JsonTreeView jsonString={selectedRowJson} />
            ) : inspectorTab === "structure" ? (
              <div className="flex-1 overflow-y-auto p-2 text-xs space-y-1">
                {activeTab.tableColumns && activeTab.tableColumns.length > 0 ? (
                  activeTab.tableColumns.map((col) => (
                    <div
                      key={col.name}
                      className="px-2 py-1.5 rounded bg-zinc-950/60 border border-zinc-800/80 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="font-mono-code text-zinc-200 truncate flex items-center gap-1.5">
                          {col.name}
                          {col.is_primary_key && (
                            <span className="px-1 rounded text-[10px] bg-amber-500/20 text-amber-400 font-semibold">
                              PK
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-zinc-500">
                          {col.nullable ? "NULL" : "NOT NULL"}
                        </div>
                      </div>
                      <span className="font-mono-code text-[11px] text-sky-400 shrink-0">
                        {col.data_type}
                      </span>
                    </div>
                  ))
                ) : (
                  <div className="p-3 text-zinc-500 text-center">
                    Open a table from the sidebar to inspect its column structure.
                  </div>
                )}
              </div>
            ) : inspectorTab === "indexes" ? (
              <div className="flex-1 overflow-y-auto p-2 text-xs space-y-1.5">
                {activeTab.sourceTable && (
                  <button
                    onClick={() =>
                      handleNewTab(
                        `CREATE INDEX idx_${activeTab.sourceTable}_col ON ${
                          activeConn?.kind === "mysql"
                            ? `\`${activeTab.sourceTable}\``
                            : `"${activeTab.sourceTable}"`
                        } (column_name);`
                      )
                    }
                    className="w-full py-1 px-2 rounded border border-sky-500/30 bg-sky-500/10 text-sky-400 hover:bg-sky-500/20 flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" /> New Index SQL
                  </button>
                )}
                {activeTab.tableIndexes && activeTab.tableIndexes.length > 0 ? (
                  activeTab.tableIndexes.map((idx) => (
                    <div
                      key={idx.name}
                      className="px-2 py-1.5 rounded bg-zinc-950/60 border border-zinc-800/80 space-y-0.5"
                    >
                      <div className="font-mono-code text-zinc-200 truncate flex items-center justify-between gap-1">
                        <span className="truncate">{idx.name}</span>
                        <span className="text-[10px] text-sky-400 shrink-0">{idx.index_type}</span>
                      </div>
                      <div className="text-[11px] font-mono-code text-zinc-400 truncate">
                        ({idx.columns})
                      </div>
                      <div className="flex gap-1 pt-0.5">
                        {idx.is_primary && (
                          <span className="px-1 rounded text-[10px] bg-amber-500/20 text-amber-400 font-semibold">
                            PRIMARY
                          </span>
                        )}
                        {idx.is_unique && !idx.is_primary && (
                          <span className="px-1 rounded text-[10px] bg-emerald-500/20 text-emerald-400 font-semibold">
                            UNIQUE
                          </span>
                        )}
                      </div>
                    </div>
                  ))
                ) : (
                  <div className="p-3 text-zinc-500 text-center">
                    No indexes found or no table selected.
                  </div>
                )}
              </div>
            ) : (
              <div className="flex-1 flex flex-col min-h-0">
                {activeTab.tableDdl ? (
                  <>
                    <div className="p-2 border-b border-zinc-800 flex items-center gap-1.5 text-xs">
                      <button
                        onClick={() => navigator.clipboard.writeText(activeTab.tableDdl || "")}
                        className="flex-1 py-1 px-2 rounded border border-zinc-700 hover:bg-zinc-800 flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <Copy className="w-3 h-3" /> Copy DDL
                      </button>
                      <button
                        onClick={() => handleNewTab(activeTab.tableDdl || "")}
                        className="flex-1 py-1 px-2 rounded bg-sky-500/15 text-sky-400 hover:bg-sky-500/25 cursor-pointer"
                      >
                        Open in Tab
                      </button>
                    </div>
                    <pre className="flex-1 p-3 text-xs font-mono-code overflow-auto text-zinc-300 whitespace-pre-wrap select-text">
                      {activeTab.tableDdl}
                    </pre>
                  </>
                ) : (
                  <div className="p-3 text-xs text-zinc-500 text-center">
                    Open a table from the sidebar to generate its DDL.
                  </div>
                )}
              </div>
            )}
          </aside>
        )}
      </div>

      {/* Bottom Status Bar */}
      <footer className="h-6 px-3 border-t border-zinc-800 bg-zinc-900 text-[11px] text-zinc-500 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-3">
          <span className="flex items-center gap-1.5">
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                activeConn ? "bg-emerald-500" : "bg-zinc-600"
              }`}
            />
            {serverVersion}
          </span>
        </div>
        <div className="font-mono-code flex items-center gap-2">
          {isPortable && (
            <span className="px-1.5 py-0.2 rounded bg-cyan-500/15 text-cyan-400 text-[10px]">
              PORTABLE
            </span>
          )}
          <span>LDBM v0.1.0 • QubaLabs</span>
        </div>
      </footer>

      {showImportCsv && activeConnId && activeConn && activeTab.sourceTable && (
        <ImportCsvModal
          connectionId={activeConnId}
          kind={activeConn.kind}
          schema={activeSchema}
          tableName={activeTab.sourceTable}
          onClose={() => setShowImportCsv(false)}
          onImported={() => handleApplyTableFilter()}
        />
      )}

      {showMockData &&
        activeConnId &&
        activeConn &&
        activeTab.sourceTable &&
        activeTab.tableColumns && (
          <MockDataModal
            connectionId={activeConnId}
            kind={activeConn.kind}
            schema={activeSchema}
            tableName={activeTab.sourceTable}
            columns={activeTab.tableColumns}
            onClose={() => setShowMockData(false)}
            onSeeded={() => handleApplyTableFilter()}
          />
        )}

      {showConnModal && (
        <ConnectionModal
          initialConfig={editingConn}
          onClose={() => {
            setShowConnModal(false);
            setEditingConn(null);
          }}
          onSave={handleSaveConnection}
        />
      )}

      {showHistoryModal && (
        <HistoryModal
          onClose={() => setShowHistoryModal(false)}
          onSelectSql={(sql) => updateTab(activeTab.id, { sql })}
        />
      )}

      {showErdModal && activeConnId && (
        <ErdModal
          connectionId={activeConnId}
          schema={activeSchema}
          tables={tables}
          onClose={() => setShowErdModal(false)}
          onOpenTable={handleOpenTable}
        />
      )}

      {showSchemaDiff && (
        <SchemaDiffModal
          connections={connections}
          onClose={() => setShowSchemaDiff(false)}
          onOpenSql={(sql) => handleNewTab(sql)}
        />
      )}

      {paramPrompt && (
        <div
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
          onClick={() => setParamPrompt(null)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={async (e) => {
              e.preventDefault();
              let resolved = paramPrompt.sql;
              for (const p of paramPrompt.params) {
                const raw = paramPrompt.values[p] ?? "";
                const replacement = /^-?\d+(\.\d+)?$/.test(raw)
                  ? raw
                  : `'${raw.replace(/'/g, "''")}'`;
                resolved = resolved.replace(new RegExp(`:${p}\\b`, "g"), replacement);
              }
              setParamPrompt(null);
              await handleRunSql(resolved, true);
            }}
            className="w-full max-w-sm rounded-lg border border-zinc-800 bg-zinc-900 shadow-2xl p-4 space-y-3 text-xs"
          >
            <div className="font-semibold text-sm">Query Parameters</div>
            {paramPrompt.params.map((p) => (
              <div key={p}>
                <label className="block font-mono-code text-sky-400 mb-1">:{p}</label>
                <input
                  autoFocus={p === paramPrompt.params[0]}
                  value={paramPrompt.values[p] ?? ""}
                  onChange={(e) =>
                    setParamPrompt((prev) =>
                      prev
                        ? { ...prev, values: { ...prev.values, [p]: e.target.value } }
                        : null
                    )
                  }
                  className="w-full px-2.5 py-1.5 rounded bg-zinc-950 border border-zinc-800 focus:outline-none focus:border-sky-500"
                  placeholder={`Value for :${p}`}
                />
              </div>
            ))}
            <div className="flex justify-end gap-2 pt-2 border-t border-zinc-800">
              <button
                type="button"
                onClick={() => setParamPrompt(null)}
                className="px-3 py-1 rounded border border-zinc-700 hover:bg-zinc-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-3 py-1 rounded bg-sky-500 text-zinc-950 font-semibold hover:bg-sky-400 cursor-pointer"
              >
                Execute
              </button>
            </div>
          </form>
        </div>
      )}

      {showSqlPreview && (
        <div
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
          onClick={() => setShowSqlPreview(false)}
        >
          <div
            className="w-full max-w-lg rounded-lg border border-zinc-800 bg-zinc-900 shadow-2xl overflow-hidden text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-2.5 border-b border-zinc-800 font-semibold flex items-center justify-between">
              <span>Preview Pending SQL Changes</span>
              <button
                onClick={() => setShowSqlPreview(false)}
                className="text-zinc-400 hover:text-zinc-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <pre className="p-4 max-h-72 overflow-auto font-mono-code text-zinc-200 bg-zinc-950 whitespace-pre-wrap">
              {buildUpdateStatements().join("\n")}
            </pre>
            <div className="px-4 py-2.5 border-t border-zinc-800 flex justify-end gap-2">
              <button
                onClick={() => setShowSqlPreview(false)}
                className="px-3 py-1 rounded border border-zinc-700 hover:bg-zinc-800 cursor-pointer"
              >
                Close
              </button>
              <button
                onClick={handleCommitEdits}
                className="px-3 py-1 rounded bg-amber-500 text-zinc-950 font-semibold hover:bg-amber-400 cursor-pointer"
              >
                Commit Changes
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Command Palette */}
      {showCmdPalette && (
        <div
          className="fixed inset-0 z-50 bg-black/55 flex items-start justify-center pt-20 p-4"
          onClick={() => setShowCmdPalette(false)}
        >
          <div
            className="w-full max-w-md rounded-lg border border-zinc-800 bg-zinc-900 shadow-2xl overflow-hidden text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-2.5 border-b border-zinc-800">
              <input
                autoFocus
                value={cmdSearch}
                onChange={(e) => setCmdSearch(e.target.value)}
                placeholder="Jump to table, switch connection, or run action..."
                className="w-full px-2 py-1 bg-transparent focus:outline-none text-zinc-100"
              />
            </div>
            <div className="max-h-64 overflow-y-auto p-1.5 space-y-0.5">
              {tables
                .filter((t) => t.name.toLowerCase().includes(cmdSearch.toLowerCase()))
                .slice(0, 8)
                .map((t) => (
                  <button
                    key={t.name}
                    onClick={() => {
                      setShowCmdPalette(false);
                      handleOpenTable(t.name);
                    }}
                    className="w-full text-left px-2.5 py-1.5 rounded hover:bg-zinc-800 flex items-center justify-between cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <ChevronRight className="w-3 h-3 text-sky-400" />
                      Open table: <b>{t.name}</b>
                    </span>
                    <span className="text-zinc-500">Table</span>
                  </button>
                ))}
              <button
                onClick={() => {
                  setShowCmdPalette(false);
                  setShowConnModal(true);
                }}
                className="w-full text-left px-2.5 py-1.5 rounded hover:bg-zinc-800 flex items-center justify-between cursor-pointer"
              >
                <span>New Database Connection...</span>
                <span className="text-zinc-500">Action</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {showShortcuts && <ShortcutModal onClose={() => setShowShortcuts(false)} />}

      {profileColIdx !== null && activeTab.columns[profileColIdx] && (
        <ColumnStatsModal
          column={activeTab.columns[profileColIdx]}
          colIdx={profileColIdx}
          rows={activeTab.rows}
          onClose={() => setProfileColIdx(null)}
        />
      )}

      {showCloneModal && (
        <CloneResultModal
          connections={connections}
          activeConnId={activeConnId}
          defaultTableName={`cloned_${activeTab.sourceTable || activeTab.title.replace(/\.sql$/, "")}`}
          columns={activeTab.columns}
          rows={activeTab.rows}
          onClose={() => setShowCloneModal(false)}
          onSuccess={(msg) => {
            setScriptMessages((prev) => [
              ...prev,
              { id: crypto.randomUUID(), sql: "CLONE TO DB", status: "ok", detail: msg, elapsedMs: 0 },
            ]);
            setResultViewTab("messages");
          }}
        />
      )}
    </div>
  );
}
