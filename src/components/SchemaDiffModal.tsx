import { useState } from "react";
import { GitCompare, Play, X } from "lucide-react";
import { connectDb, getTableColumns, listSchemas, listTables } from "../services/ipc";
import type { ConnectionConfig } from "../types/db";

interface SchemaDiffModalProps {
  connections: ConnectionConfig[];
  onClose: () => void;
  onOpenSql: (sql: string) => void;
}

interface DiffItem {
  kind: "missing_table" | "missing_column" | "type_mismatch";
  table: string;
  detail: string;
  sql: string;
}

export function SchemaDiffModal({ connections, onClose, onOpenSql }: SchemaDiffModalProps) {
  const [sourceId, setSourceId] = useState(connections[0]?.id ?? "");
  const [targetId, setTargetId] = useState(connections[1]?.id ?? connections[0]?.id ?? "");
  const [diffs, setDiffs] = useState<DiffItem[]>([]);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleCompare = async () => {
    const src = connections.find((c) => c.id === sourceId);
    const tgt = connections.find((c) => c.id === targetId);
    if (!src || !tgt) return;

    setRunning(true);
    setError(null);
    setDiffs([]);
    try {
      await connectDb(src);
      await connectDb(tgt);
      const [srcSchemas, tgtSchemas] = await Promise.all([
        listSchemas(src.id),
        listSchemas(tgt.id),
      ]);
      const srcSchema = srcSchemas[0] ?? (src.kind === "postgres" ? "public" : "main");
      const tgtSchema = tgtSchemas[0] ?? (tgt.kind === "postgres" ? "public" : "main");

      const [srcTables, tgtTables] = await Promise.all([
        listTables(src.id, srcSchema),
        listTables(tgt.id, tgtSchema),
      ]);

      const tgtTableMap = new Set(tgtTables.map((t) => t.name));
      const found: DiffItem[] = [];
      const q = tgt.kind === "mysql" ? "`" : '"';

      for (const t of srcTables) {
        if (!tgtTableMap.has(t.name)) {
          found.push({
            kind: "missing_table",
            table: t.name,
            detail: `Table '${t.name}' exists in ${src.name} but is missing in ${tgt.name}.`,
            sql: `-- Missing table ${t.name} in target (${tgt.name})`,
          });
          continue;
        }
        const [srcCols, tgtCols] = await Promise.all([
          getTableColumns(src.id, srcSchema, t.name),
          getTableColumns(tgt.id, tgtSchema, t.name),
        ]);
        const tgtColMap = new Map(tgtCols.map((c) => [c.name, c]));
        for (const col of srcCols) {
          const match = tgtColMap.get(col.name);
          if (!match) {
            found.push({
              kind: "missing_column",
              table: t.name,
              detail: `Column '${col.name}' (${col.data_type}) missing in ${tgt.name}.${t.name}`,
              sql: `ALTER TABLE ${q}${t.name}${q} ADD COLUMN ${q}${col.name}${q} ${col.data_type}${
                col.nullable ? "" : " NOT NULL"
              };`,
            });
          } else if (match.data_type.toLowerCase() !== col.data_type.toLowerCase()) {
            found.push({
              kind: "type_mismatch",
              table: t.name,
              detail: `Column '${t.name}.${col.name}' type differs: ${col.data_type} vs ${match.data_type}`,
              sql: `-- Type mismatch on ${t.name}.${col.name}: source=${col.data_type}, target=${match.data_type}`,
            });
          }
        }
      }
      setDiffs(found);
    } catch (err) {
      setError(String(err));
    } finally {
      setRunning(false);
    }
  };

  const migrationSql = diffs.map((d) => d.sql).join("\n");

  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4" onClick={onClose}>
      <div
        className="w-full max-w-2xl h-[540px] rounded-lg border border-zinc-800 bg-zinc-900 shadow-2xl flex flex-col overflow-hidden text-xs"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-zinc-800 flex items-center justify-between">
          <div className="flex items-center gap-2 font-semibold text-sm">
            <GitCompare className="w-4 h-4 text-sky-400" />
            Lightweight Schema Diff
          </div>
          <button onClick={onClose} className="text-zinc-400 hover:text-zinc-200 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3 border-b border-zinc-800 grid grid-cols-5 gap-2 items-end">
          <div className="col-span-2">
            <label className="block text-zinc-400 mb-1">Source (e.g. DEV)</label>
            <select
              value={sourceId}
              onChange={(e) => setSourceId(e.target.value)}
              className="w-full px-2 py-1.5 rounded bg-zinc-950 border border-zinc-800"
            >
              {connections.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.env.toUpperCase()})
                </option>
              ))}
            </select>
          </div>
          <div className="col-span-2">
            <label className="block text-zinc-400 mb-1">Target (e.g. PROD)</label>
            <select
              value={targetId}
              onChange={(e) => setTargetId(e.target.value)}
              className="w-full px-2 py-1.5 rounded bg-zinc-950 border border-zinc-800"
            >
              {connections.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.env.toUpperCase()})
                </option>
              ))}
            </select>
          </div>
          <button
            onClick={handleCompare}
            disabled={running || connections.length === 0}
            className="py-1.5 px-3 rounded bg-sky-500 text-zinc-950 font-semibold hover:bg-sky-400 disabled:opacity-50 flex items-center justify-center gap-1 cursor-pointer"
          >
            <Play className="w-3 h-3 fill-current" />
            {running ? "..." : "Compare"}
          </button>
        </div>

        {error && (
          <div className="px-3 py-2 bg-red-500/10 border-b border-red-500/30 text-red-400 font-mono-code">
            {error}
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
          {diffs.length === 0 ? (
            <div className="py-12 text-center text-zinc-500">
              {running ? "Comparing schemas..." : "Select Source & Target and click Compare."}
            </div>
          ) : (
            diffs.map((d, i) => (
              <div
                key={i}
                className={`p-2 rounded border font-mono-code text-[11px] ${
                  d.kind === "missing_table"
                    ? "bg-amber-500/10 border-amber-500/30 text-amber-300"
                    : d.kind === "missing_column"
                    ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-300"
                    : "bg-sky-500/10 border-sky-500/30 text-sky-300"
                }`}
              >
                <div>{d.detail}</div>
              </div>
            ))
          )}
        </div>

        {diffs.length > 0 && (
          <div className="px-4 py-2.5 border-t border-zinc-800 flex justify-between items-center">
            <span className="text-zinc-400">{diffs.length} difference(s) found</span>
            <button
              onClick={() => {
                onOpenSql(migrationSql);
                onClose();
              }}
              className="px-3 py-1 rounded bg-sky-500 text-zinc-950 font-semibold hover:bg-sky-400 cursor-pointer"
            >
              Open Migration SQL in Tab
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
