import { useEffect, useMemo, useRef, useState } from "react";
import { format as formatSql } from "sql-formatter";
import {
  ChevronRight,
  Clock,
  Command,
  Database,
  Download,
  PanelLeft,
  PanelRight,
  Play,
  Plus,
  RefreshCw,
  Search,
  Square,
  Table2,
  Wand2,
  X,
} from "lucide-react";
import { ConnectionModal } from "./components/ConnectionModal";
import { HistoryModal } from "./components/HistoryModal";
import { formatCellText, ResultGrid } from "./components/ResultGrid";
import { SqlEditor } from "./components/SqlEditor";
import {
  cancelQuery,
  connectDb,
  executeQueryStream,
  exportResultToFile,
  getTableColumns,
  listSchemas,
  listTables,
} from "./services/ipc";
import type { ConnectionConfig, QueryTab, TableMeta } from "./types/db";

const STORAGE_KEY = "ldbm_connections_v1";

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

  const [tabs, setTabs] = useState<QueryTab[]>(() => [createTab(1)]);
  const [activeTabId, setActiveTabId] = useState<string>(() => tabs[0].id);
  const [limit, setLimit] = useState<number>(1000);
  const [selectedRowIdx, setSelectedRowIdx] = useState<number | null>(null);

  const [showSidebar, setShowSidebar] = useState(true);
  const [showInspector, setShowInspector] = useState(true);
  const [showConnModal, setShowConnModal] = useState(false);
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [showCmdPalette, setShowCmdPalette] = useState(false);
  const [cmdSearch, setCmdSearch] = useState("");
  const filterInputRef = useRef<HTMLInputElement>(null);

  const activeConn = useMemo(
    () => connections.find((c) => c.id === activeConnId) ?? null,
    [connections, activeConnId]
  );

  const activeTab = useMemo(
    () => tabs.find((t) => t.id === activeTabId) ?? tabs[0],
    [tabs, activeTabId]
  );

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(connections));
  }, [connections]);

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
      } else if (e.key === "Escape") {
        setShowCmdPalette(false);
        setShowHistoryModal(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [tabs.length]);

  const handleConnect = async (config: ConnectionConfig) => {
    try {
      const info = await connectDb(config);
      setActiveConnId(config.id);
      setServerVersion(info.version);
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
    } catch (err) {
      updateTab(activeTab.id, { error: String(err) });
    }
  };

  const handleSaveConnection = async (config: ConnectionConfig) => {
    setConnections((prev) => [...prev, config]);
    setShowConnModal(false);
    await handleConnect(config);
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

  const handleRunSql = async (sqlToRun: string) => {
    if (!activeConnId) {
      updateTab(activeTab.id, { error: "No active connection. Add or select a connection first." });
      return;
    }

    if (
      activeConn?.env === "prod" &&
      /\b(DROP|TRUNCATE|DELETE|ALTER)\b/i.test(sqlToRun) &&
      !window.confirm("PROD Safety Guard: This query may modify or delete production data. Execute?")
    ) {
      return;
    }

    const targetTabId = activeTab.id;
    const queryId = crypto.randomUUID();
    setSelectedRowIdx(null);
    updateTab(targetTabId, {
      isRunning: true,
      activeQueryId: queryId,
      error: null,
      columns: [],
      rows: [],
      elapsedMs: null,
      affectedRows: null,
    });

    try {
      await executeQueryStream(activeConnId, queryId, sqlToRun, limit, (chunk) => {
        if (chunk.event === "Columns") {
          updateTab(targetTabId, { columns: chunk.data.columns });
        } else if (chunk.event === "Rows") {
          setTabs((prev) =>
            prev.map((t) =>
              t.id === targetTabId ? { ...t, rows: [...t.rows, ...chunk.data.rows] } : t
            )
          );
        } else if (chunk.event === "Done") {
          updateTab(targetTabId, {
            isRunning: false,
            activeQueryId: undefined,
            elapsedMs: chunk.data.elapsed_ms,
            affectedRows: chunk.data.affected_rows,
          });
        }
      });
    } catch (err) {
      updateTab(targetTabId, { isRunning: false, activeQueryId: undefined, error: String(err) });
    }
  };

  const handleCancelQuery = async () => {
    if (activeTab.activeQueryId) {
      await cancelQuery(activeTab.activeQueryId);
    }
  };

  const handleFormatSql = () => {
    try {
      const formatted = formatSql(activeTab.sql, {
        language: activeConn?.kind === "postgres" ? "postgresql" : "sqlite",
        keywordCase: "upper",
      });
      updateTab(activeTab.id, { sql: formatted });
    } catch {
      // Keep original SQL if syntax is incomplete
    }
  };

  const handleExport = async (formatType: "csv" | "json") => {
    if (activeTab.columns.length === 0) return;
    if (formatType === "csv") {
      const escapeCsv = (val: string) =>
        /[",\n]/.test(val) ? `"${val.replace(/"/g, '""')}"` : val;
      const header = activeTab.columns.map((c) => escapeCsv(c.name)).join(",");
      const body = activeTab.rows
        .map((row) =>
          row
            .map((cell) => (cell.type === "Null" ? "" : escapeCsv(formatCellText(cell))))
            .join(",")
        )
        .join("\n");
      await exportResultToFile(`${activeTab.title.replace(/\.sql$/, "")}.csv`, "csv", `${header}\n${body}`);
    } else {
      const data = activeTab.rows.map((row) => {
        const obj: Record<string, string | number | boolean | null> = {};
        activeTab.columns.forEach((col, i) => {
          const cell = row[i];
          if (!cell || cell.type === "Null") obj[col.name] = null;
          else if (cell.type === "Bool" || cell.type === "Int" || cell.type === "Float")
            obj[col.name] = cell.value;
          else obj[col.name] = formatCellText(cell);
        });
        return obj;
      });
      await exportResultToFile(
        `${activeTab.title.replace(/\.sql$/, "")}.json`,
        "json",
        JSON.stringify(data, null, 2)
      );
    }
  };

  const handleOpenTable = async (tableName: string) => {
    if (!activeConnId) return;
    const cols = await getTableColumns(activeConnId, activeSchema, tableName);
    setSchemaAutocomplete((prev) => ({
      ...prev,
      [tableName]: cols.map((c) => c.name),
    }));
    const sql =
      activeConn?.kind === "postgres"
        ? `SELECT * FROM "${activeSchema}"."${tableName}" LIMIT ${limit};`
        : `SELECT * FROM "${tableName}" LIMIT ${limit};`;
    updateTab(activeTab.id, { sql, title: tableName });
    await handleRunSql(sql);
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

  return (
    <div className="h-screen w-screen flex flex-col bg-zinc-950 text-zinc-100 overflow-hidden select-none">
      {/* Top Bar */}
      <header className="h-9 px-3 border-b border-zinc-800 bg-zinc-900/90 flex items-center justify-between text-xs shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <button
            onClick={() => setShowSidebar((v) => !v)}
            className="p-1 rounded hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 cursor-pointer"
            title="Toggle Sidebar (Ctrl+B)"
          >
            <PanelLeft className="w-4 h-4" />
          </button>
          <span className="font-semibold tracking-wide text-zinc-100">LDBM</span>
          {activeConn ? (
            <div className="flex items-center gap-1.5 px-2 py-0.5 rounded bg-zinc-950 border border-zinc-800">
              <Database className="w-3 h-3 text-sky-400" />
              <span className="font-medium truncate">{activeConn.name}</span>
              <span className={`px-1 rounded text-[10px] font-semibold border uppercase ${envBadgeColor}`}>
                {activeConn.env}
              </span>
            </div>
          ) : (
            <span className="text-zinc-500">No connection selected</span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowCmdPalette(true)}
            className="px-2 py-1 rounded bg-zinc-950 border border-zinc-800 text-zinc-400 hover:text-zinc-200 flex items-center gap-1.5 cursor-pointer"
          >
            <Command className="w-3 h-3" />
            <span>Command Palette</span>
            <span className="font-mono-code text-[10px] text-zinc-500">Ctrl+K</span>
          </button>
          <button
            onClick={() => setShowInspector((v) => !v)}
            className="p-1 rounded hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 cursor-pointer"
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
          <aside className="w-60 shrink-0 border-r border-zinc-800 bg-zinc-900/50 flex flex-col min-h-0">
            <div className="p-2 border-b border-zinc-800 flex items-center justify-between text-xs">
              <span className="font-semibold text-zinc-400 uppercase tracking-wider text-[11px]">
                Connections
              </span>
              <button
                onClick={() => setShowConnModal(true)}
                className="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-400 hover:bg-sky-500/25 flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3 h-3" /> New
              </button>
            </div>

            {/* Connection List */}
            <div className="max-h-36 overflow-y-auto p-1.5 space-y-0.5 border-b border-zinc-800 text-xs">
              {connections.length === 0 ? (
                <div className="px-2 py-2 text-zinc-500 text-center">
                  Click <b>+ New</b> to connect SQLite or PostgreSQL.
                </div>
              ) : (
                connections.map((conn) => (
                  <button
                    key={conn.id}
                    onClick={() => handleConnect(conn)}
                    className={`w-full text-left px-2 py-1 rounded flex items-center justify-between cursor-pointer ${
                      conn.id === activeConnId
                        ? "bg-sky-500/15 text-sky-300 font-medium"
                        : "hover:bg-zinc-800/70 text-zinc-300"
                    }`}
                  >
                    <span className="truncate flex items-center gap-1.5">
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          conn.env === "prod"
                            ? "bg-red-500"
                            : conn.env === "staging"
                            ? "bg-amber-500"
                            : "bg-emerald-500"
                        }`}
                      />
                      {conn.name}
                    </span>
                    <span className="text-[10px] text-zinc-500 uppercase">{conn.kind}</span>
                  </button>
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
                onClick={handleFormatSql}
                className="px-2 py-1 rounded border border-zinc-800 hover:bg-zinc-800 text-zinc-300 flex items-center gap-1 cursor-pointer"
                title="Format SQL (Shift+Alt+F)"
              >
                <Wand2 className="w-3 h-3" /> Format
              </button>
              <button
                onClick={() => setShowHistoryModal(true)}
                className="px-2 py-1 rounded border border-zinc-800 hover:bg-zinc-800 text-zinc-300 flex items-center gap-1 cursor-pointer"
                title="Query History"
              >
                <Clock className="w-3 h-3" /> History
              </button>
              {activeTab.elapsedMs !== null && (
                <span className="font-mono-code text-zinc-400 ml-1">
                  {activeTab.rows.length} rows • {activeTab.elapsedMs} ms
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 text-zinc-400">
              {activeTab.columns.length > 0 && (
                <>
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
                </>
              )}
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
            <div className="h-44 border-b border-zinc-800 shrink-0">
              <SqlEditor
                value={activeTab.sql}
                onChange={(sql) => updateTab(activeTab.id, { sql })}
                onExecute={handleRunSql}
                onFormat={handleFormatSql}
                dialect={activeConn?.kind ?? "sqlite"}
                schemaTables={schemaAutocomplete}
              />
            </div>

            {activeTab.error && (
              <div className="px-3 py-2 bg-red-500/10 border-b border-red-500/30 text-red-400 text-xs font-mono-code">
                {activeTab.error}
              </div>
            )}

            {activeTab.affectedRows !== null && activeTab.columns.length === 0 && (
              <div className="px-3 py-2 bg-emerald-500/10 border-b border-emerald-500/30 text-emerald-400 text-xs font-mono-code">
                Query OK — {activeTab.affectedRows} row(s) affected ({activeTab.elapsedMs} ms)
              </div>
            )}

            <div className="flex-1 min-h-0">
              <ResultGrid
                columns={activeTab.columns}
                rows={activeTab.rows}
                selectedRowIdx={selectedRowIdx}
                onSelectRow={setSelectedRowIdx}
              />
            </div>
          </div>
        </main>

        {/* Right Row Inspector */}
        {showInspector && (
          <aside className="w-64 shrink-0 border-l border-zinc-800 bg-zinc-900/50 flex flex-col min-h-0">
            <div className="h-8 px-3 border-b border-zinc-800 flex items-center justify-between text-xs font-semibold text-zinc-300">
              <span>Row Inspector</span>
              <span className="text-[10px] font-mono-code text-zinc-500">JSON</span>
            </div>
            <pre className="flex-1 p-3 text-xs font-mono-code overflow-auto text-zinc-300 whitespace-pre-wrap select-text">
              {selectedRowJson ?? "Select a row in the grid to inspect its values."}
            </pre>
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
        <div className="font-mono-code">LDBM v0.1.0 • Tauri v2 + Rust</div>
      </footer>

      {showConnModal && (
        <ConnectionModal
          onClose={() => setShowConnModal(false)}
          onSave={handleSaveConnection}
        />
      )}

      {showHistoryModal && (
        <HistoryModal
          onClose={() => setShowHistoryModal(false)}
          onSelectSql={(sql) => updateTab(activeTab.id, { sql })}
        />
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
    </div>
  );
}
