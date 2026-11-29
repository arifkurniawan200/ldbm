import { useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { Database, FolderOpen, X } from "lucide-react";
import { isTauriRuntime, testConnection } from "../services/ipc";
import type { ConnectionConfig, DbKind, EnvTag } from "../types/db";

interface ConnectionModalProps {
  initialConfig?: ConnectionConfig | null;
  onClose: () => void;
  onSave: (config: ConnectionConfig) => void;
}

export function ConnectionModal({ initialConfig, onClose, onSave }: ConnectionModalProps) {
  const isEdit = Boolean(initialConfig);
  const [name, setName] = useState(initialConfig?.name ?? "local-sqlite");
  const [kind, setKind] = useState<DbKind>(initialConfig?.kind ?? "sqlite");
  const [env, setEnv] = useState<EnvTag>(initialConfig?.env ?? "dev");
  const [host, setHost] = useState(initialConfig?.host ?? "localhost");
  const [port, setPort] = useState(initialConfig?.port ?? 5432);
  const [database, setDatabase] = useState(initialConfig?.database ?? "");
  const [username, setUsername] = useState(initialConfig?.username ?? "postgres");
  const [password, setPassword] = useState("");
  const [sslMode, setSslMode] = useState<"disable" | "require">(
    initialConfig?.ssl_mode ?? "disable"
  );
  const [autoConnect, setAutoConnect] = useState<boolean>(
    initialConfig?.auto_connect ?? false
  );
  const [testResult, setTestResult] = useState<{ ok: boolean; msg: string } | null>(null);
  const [testing, setTesting] = useState(false);

  const buildConfig = (): ConnectionConfig => ({
    id: initialConfig?.id ?? crypto.randomUUID(),
    name: name.trim() || "Unnamed Connection",
    kind,
    env,
    host: kind !== "sqlite" ? host : undefined,
    port: kind !== "sqlite" ? port : undefined,
    database: database.trim(),
    username: kind !== "sqlite" ? username : undefined,
    password: kind !== "sqlite" && password ? password : undefined,
    ssl_mode: kind !== "sqlite" ? sslMode : undefined,
    auto_connect: autoConnect,
  });

  const handleKindChange = (nextKind: DbKind) => {
    setKind(nextKind);
    if (nextKind === "mysql") {
      setPort(3306);
      setUsername("root");
    } else if (nextKind === "postgres") {
      setPort(5432);
      setUsername("postgres");
    }
  };

  const handleBrowseSqlite = async () => {
    if (!isTauriRuntime()) {
      setDatabase("/tmp/sample.sqlite");
      return;
    }
    const selected = await open({
      multiple: false,
      filters: [{ name: "SQLite Database", extensions: ["db", "sqlite", "sqlite3"] }],
    });
    if (typeof selected === "string") {
      setDatabase(selected);
    }
  };

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const info = await testConnection(buildConfig());
      setTestResult({ ok: true, msg: `Connected (${info.version}, ${info.latency_ms} ms)` });
    } catch (err) {
      setTestResult({ ok: false, msg: String(err) });
    } finally {
      setTesting(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!database.trim()) return;
    onSave(buildConfig());
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div className="w-full max-w-md rounded-lg border border-zinc-800 bg-zinc-900 shadow-2xl overflow-hidden text-xs">
        <div className="px-4 py-3 border-b border-zinc-800 flex items-center justify-between">
          <div className="flex items-center gap-2 font-semibold text-sm">
            <Database className="w-4 h-4 text-sky-400" />
            {isEdit ? "Edit Database Connection" : "New Database Connection"}
          </div>
          <button onClick={onClose} className="text-zinc-400 hover:text-zinc-200 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-zinc-400 mb-1">Engine</label>
              <select
                value={kind}
                onChange={(e) => handleKindChange(e.target.value as DbKind)}
                className="w-full px-2.5 py-1.5 rounded bg-zinc-950 border border-zinc-800 focus:outline-none focus:border-sky-500"
              >
                <option value="sqlite">SQLite</option>
                <option value="postgres">PostgreSQL</option>
                <option value="mysql">MySQL / MariaDB</option>
              </select>
            </div>
            <div>
              <label className="block text-zinc-400 mb-1">Environment</label>
              <select
                value={env}
                onChange={(e) => setEnv(e.target.value as EnvTag)}
                className="w-full px-2.5 py-1.5 rounded bg-zinc-950 border border-zinc-800 focus:outline-none focus:border-sky-500"
              >
                <option value="dev">DEV</option>
                <option value="staging">STAGING</option>
                <option value="prod">PROD (Extra Guard)</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-zinc-400 mb-1">Connection Name</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded bg-zinc-950 border border-zinc-800 focus:outline-none focus:border-sky-500"
              placeholder="e.g. pg-prod-core"
            />
          </div>

          {kind !== "sqlite" && (
            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2">
                <label className="block text-zinc-400 mb-1">Host</label>
                <input
                  value={host}
                  onChange={(e) => setHost(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded bg-zinc-950 border border-zinc-800 focus:outline-none focus:border-sky-500"
                />
              </div>
              <div>
                <label className="block text-zinc-400 mb-1">Port</label>
                <input
                  type="number"
                  value={port}
                  onChange={(e) => setPort(Number(e.target.value))}
                  className="w-full px-2.5 py-1.5 rounded bg-zinc-950 border border-zinc-800 focus:outline-none focus:border-sky-500"
                />
              </div>
            </div>
          )}

          <div>
            <label className="block text-zinc-400 mb-1">
              {kind === "sqlite" ? "SQLite File Path" : "Database Name"}
            </label>
            <div className="flex gap-2">
              <input
                value={database}
                onChange={(e) => setDatabase(e.target.value)}
                required
                className="flex-1 px-2.5 py-1.5 rounded bg-zinc-950 border border-zinc-800 focus:outline-none focus:border-sky-500"
                placeholder={kind === "sqlite" ? "C:\\data\\app.db" : "app_db"}
              />
              {kind === "sqlite" && (
                <button
                  type="button"
                  onClick={handleBrowseSqlite}
                  className="px-2.5 py-1.5 rounded border border-zinc-800 bg-zinc-950 hover:bg-zinc-800 flex items-center gap-1 cursor-pointer"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  Browse
                </button>
              )}
            </div>
          </div>

          {kind !== "sqlite" && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-zinc-400 mb-1">Username</label>
                  <input
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded bg-zinc-950 border border-zinc-800 focus:outline-none focus:border-sky-500"
                  />
                </div>
                <div>
                  <label className="block text-zinc-400 mb-1">
                    Password {isEdit && <span className="text-zinc-500">(leave blank to keep)</span>}
                  </label>
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded bg-zinc-950 border border-zinc-800 focus:outline-none focus:border-sky-500"
                  />
                </div>
              </div>
              <div>
                <label className="block text-zinc-400 mb-1">SSL / TLS Mode</label>
                <select
                  value={sslMode}
                  onChange={(e) => setSslMode(e.target.value as "disable" | "require")}
                  className="w-full px-2.5 py-1.5 rounded bg-zinc-950 border border-zinc-800 focus:outline-none focus:border-sky-500"
                >
                  <option value="disable">Disable (Local / Private Network)</option>
                  <option value="require">Require TLS (Cloud / Neon / Supabase / RDS)</option>
                </select>
              </div>
            </>
          )}

          <label className="flex items-center gap-2 text-zinc-300 pt-1 cursor-pointer">
            <input
              type="checkbox"
              checked={autoConnect}
              onChange={(e) => setAutoConnect(e.target.checked)}
              className="accent-sky-500"
            />
            <span>Auto-connect on startup</span>
          </label>

          {testResult && (
            <div
              className={`px-3 py-2 rounded border ${
                testResult.ok
                  ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-400"
                  : "bg-red-500/10 border-red-500/30 text-red-400"
              }`}
            >
              {testResult.msg}
            </div>
          )}

          <div className="pt-2 flex items-center justify-between border-t border-zinc-800">
            <button
              type="button"
              onClick={handleTest}
              disabled={testing || !database.trim()}
              className="px-3 py-1.5 rounded border border-zinc-700 hover:bg-zinc-800 disabled:opacity-50 cursor-pointer"
            >
              {testing ? "Testing..." : "Test Connection"}
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3 py-1.5 rounded text-zinc-400 hover:text-zinc-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-3 py-1.5 rounded bg-sky-500 text-zinc-950 font-semibold hover:bg-sky-400 cursor-pointer"
              >
                {isEdit ? "Update & Connect" : "Save & Connect"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
