import { useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { Database, FolderOpen, Shield, X } from "lucide-react";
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
  const [savePassword, setSavePassword] = useState<boolean>(
    initialConfig?.save_password ?? true
  );
  const [sshEnabled, setSshEnabled] = useState<boolean>(
    initialConfig?.ssh_enabled ?? false
  );
  const [sshHost, setSshHost] = useState(initialConfig?.ssh_host ?? "");
  const [sshPort, setSshPort] = useState(initialConfig?.ssh_port ?? 22);
  const [sshUser, setSshUser] = useState(initialConfig?.ssh_user ?? "ubuntu");
  const [sshKeyPath, setSshKeyPath] = useState(initialConfig?.ssh_key_path ?? "");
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
    save_password: kind !== "sqlite" ? savePassword : false,
    ssh_enabled: kind !== "sqlite" ? sshEnabled : false,
    ssh_host: kind !== "sqlite" && sshEnabled ? sshHost.trim() : undefined,
    ssh_port: kind !== "sqlite" && sshEnabled ? sshPort : undefined,
    ssh_user: kind !== "sqlite" && sshEnabled ? sshUser.trim() : undefined,
    ssh_key_path: kind !== "sqlite" && sshEnabled && sshKeyPath.trim() ? sshKeyPath.trim() : undefined,
  });

  const handleKindChange = (nextKind: DbKind) => {
    setKind(nextKind);
    if (nextKind === "mysql") {
      setPort(3306);
      setUsername("root");
    } else if (nextKind === "postgres") {
      setPort(5432);
      setUsername("postgres");
    } else if (nextKind === "mssql") {
      setPort(1433);
      setUsername("sa");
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

  const handleBrowseSshKey = async () => {
    if (!isTauriRuntime()) return;
    const selected = await open({ multiple: false });
    if (typeof selected === "string") {
      setSshKeyPath(selected);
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
      <div className="w-full max-w-md max-h-[90vh] flex flex-col rounded-lg border border-zinc-800 bg-zinc-900 shadow-2xl overflow-hidden text-xs">
        <div className="px-4 py-3 border-b border-zinc-800 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2 font-semibold text-sm">
            <Database className="w-4 h-4 text-sky-400" />
            {isEdit ? "Edit Database Connection" : "New Database Connection"}
          </div>
          <button onClick={onClose} className="text-zinc-400 hover:text-zinc-200 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 space-y-3 overflow-y-auto">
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
                <option value="mssql">SQL Server (MSSQL)</option>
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
                    Password {isEdit && <span className="text-zinc-500">(blank = keep)</span>}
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

              {/* SSH Tunneling Section */}
              <div className="p-2.5 rounded border border-zinc-800 bg-zinc-950/60 space-y-2">
                <label className="flex items-center gap-2 text-zinc-200 font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={sshEnabled}
                    onChange={(e) => setSshEnabled(e.target.checked)}
                    className="accent-sky-500"
                  />
                  <Shield className="w-3.5 h-3.5 text-sky-400" />
                  <span>Use SSH Tunnel (Bastion)</span>
                </label>
                {sshEnabled && (
                  <div className="space-y-2 pt-1">
                    <div className="grid grid-cols-3 gap-2">
                      <div className="col-span-2">
                        <input
                          value={sshHost}
                          onChange={(e) => setSshHost(e.target.value)}
                          placeholder="SSH Host (e.g. bastion.corp.com)"
                          className="w-full px-2 py-1 rounded bg-zinc-900 border border-zinc-800 focus:outline-none focus:border-sky-500"
                        />
                      </div>
                      <input
                        type="number"
                        value={sshPort}
                        onChange={(e) => setSshPort(Number(e.target.value))}
                        placeholder="22"
                        className="w-full px-2 py-1 rounded bg-zinc-900 border border-zinc-800 focus:outline-none focus:border-sky-500"
                      />
                    </div>
                    <input
                      value={sshUser}
                      onChange={(e) => setSshUser(e.target.value)}
                      placeholder="SSH Username (e.g. ubuntu)"
                      className="w-full px-2 py-1 rounded bg-zinc-900 border border-zinc-800 focus:outline-none focus:border-sky-500"
                    />
                    <div className="flex gap-1.5">
                      <input
                        value={sshKeyPath}
                        onChange={(e) => setSshKeyPath(e.target.value)}
                        placeholder="Private Key Path (optional, uses ~/.ssh)"
                        className="flex-1 px-2 py-1 rounded bg-zinc-900 border border-zinc-800 focus:outline-none focus:border-sky-500"
                      />
                      <button
                        type="button"
                        onClick={handleBrowseSshKey}
                        className="px-2 py-1 rounded border border-zinc-800 bg-zinc-900 hover:bg-zinc-800 cursor-pointer"
                      >
                        Key...
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}

          <div className="flex flex-wrap items-center gap-4 pt-1">
            {kind !== "sqlite" && (
              <label className="flex items-center gap-2 text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={savePassword}
                  onChange={(e) => setSavePassword(e.target.checked)}
                  className="accent-sky-500"
                />
                <span>Save password</span>
              </label>
            )}
            <label className="flex items-center gap-2 text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={autoConnect}
                onChange={(e) => setAutoConnect(e.target.checked)}
                className="accent-sky-500"
              />
              <span>Auto-connect on startup</span>
            </label>
          </div>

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
