import { useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { Database, FolderOpen, X } from "lucide-react";
import { isTauriRuntime, testConnection } from "../services/ipc";
import type { ConnectionConfig, DbKind, EnvTag } from "../types/db";

interface ConnectionModalProps {
  onClose: () => void;
  onSave: (config: ConnectionConfig) => void;
}

export function ConnectionModal({ onClose, onSave }: ConnectionModalProps) {
  const [name, setName] = useState("local-sqlite");
  const [kind, setKind] = useState<DbKind>("sqlite");
  const [env, setEnv] = useState<EnvTag>("dev");
  const [host, setHost] = useState("localhost");
  const [port, setPort] = useState(5432);
  const [database, setDatabase] = useState("");
  const [username, setUsername] = useState("postgres");
  const [password, setPassword] = useState("");
  const [testResult, setTestResult] = useState<{ ok: boolean; msg: string } | null>(null);
  const [testing, setTesting] = useState(false);

  const buildConfig = (): ConnectionConfig => ({
    id: crypto.randomUUID(),
    name: name.trim() || "Unnamed Connection",
    kind,
    env,
    host: kind !== "sqlite" ? host : undefined,
    port: kind !== "sqlite" ? port : undefined,
    database: database.trim(),
    username: kind !== "sqlite" ? username : undefined,
    password: kind !== "sqlite" ? password : undefined,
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
            New Database Connection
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
                <label className="block text-zinc-400 mb-1">Password</label>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded bg-zinc-950 border border-zinc-800 focus:outline-none focus:border-sky-500"
                />
              </div>
            </div>
          )}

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
                Save & Connect
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
