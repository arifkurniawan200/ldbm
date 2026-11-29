import { useState } from "react";
import { Sparkles, X } from "lucide-react";
import { executeQueryStream } from "../services/ipc";
import type { ColumnMeta, DbKind } from "../types/db";

interface MockDataModalProps {
  connectionId: string;
  kind: DbKind;
  schema: string;
  tableName: string;
  columns: ColumnMeta[];
  onClose: () => void;
  onSeeded: () => void;
}

function generateMockValue(col: ColumnMeta, rowNum: number): string {
  const name = col.name.toLowerCase();
  const dtype = col.data_type.toLowerCase();

  if (dtype.includes("uuid") || name === "uuid") {
    return `'${crypto.randomUUID()}'`;
  }
  if (dtype.includes("bool")) {
    return rowNum % 2 === 0 ? "true" : "false";
  }
  if (dtype.includes("int") || dtype.includes("serial") || dtype.includes("number")) {
    return String(Math.floor(Math.random() * 9000) + 100 + rowNum);
  }
  if (dtype.includes("float") || dtype.includes("double") || dtype.includes("numeric") || dtype.includes("decimal")) {
    return (Math.random() * 500 + 10).toFixed(2);
  }
  if (dtype.includes("date") && !dtype.includes("time")) {
    return `'2026-11-${String((rowNum % 28) + 1).padStart(2, "0")}'`;
  }
  if (dtype.includes("time")) {
    return `'2026-11-${String((rowNum % 28) + 1).padStart(2, "0")} 12:00:00'`;
  }
  if (dtype.includes("json")) {
    return `'{"seeded":true,"idx":${rowNum}}'`;
  }
  if (name.includes("email")) {
    return `'user_${rowNum}_${Math.floor(Math.random() * 999)}@example.com'`;
  }
  if (name.includes("name")) {
    return `'Sample User ${rowNum}'`;
  }
  if (name.includes("status")) {
    return rowNum % 3 === 0 ? "'pending'" : "'active'";
  }
  return `'sample_${col.name}_${rowNum}'`;
}

export function MockDataModal({
  connectionId,
  kind,
  schema,
  tableName,
  columns,
  onClose,
  onSeeded,
}: MockDataModalProps) {
  const [rowCount, setRowCount] = useState(25);
  const [skipPk, setSkipPk] = useState(true);
  const [seeding, setSeeding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const targetCols = columns.filter((c) => !(skipPk && c.is_primary_key));

  const handleSeed = async () => {
    if (targetCols.length === 0) return;
    setSeeding(true);
    setError(null);
    const q = kind === "mysql" ? "`" : '"';
    const tableRef =
      kind === "sqlite"
        ? `${q}${tableName}${q}`
        : kind === "mssql"
        ? `[${schema}].[${tableName}]`
        : `${q}${schema}${q}.${q}${tableName}${q}`;
    const colList = targetCols
      .map((c) => (kind === "mssql" ? `[${c.name}]` : `${q}${c.name}${q}`))
      .join(", ");

    try {
      for (let i = 1; i <= rowCount; i++) {
        const vals = targetCols.map((c) => generateMockValue(c, i)).join(", ");
        const sql = `INSERT INTO ${tableRef} (${colList}) VALUES (${vals});`;
        await executeQueryStream(connectionId, crypto.randomUUID(), sql, 1, () => {});
      }
      onSeeded();
      onClose();
    } catch (err) {
      setError(String(err));
    } finally {
      setSeeding(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4" onClick={onClose}>
      <div
        className="w-full max-w-md rounded-lg border border-zinc-800 bg-zinc-900 shadow-2xl overflow-hidden text-xs"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-zinc-800 flex items-center justify-between">
          <div className="flex items-center gap-2 font-semibold text-sm">
            <Sparkles className="w-4 h-4 text-amber-400" />
            Mock Data Seeder → <span className="font-mono-code text-sky-400">{tableName}</span>
          </div>
          <button onClick={onClose} className="text-zinc-400 hover:text-zinc-200 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          <div>
            <label className="block text-zinc-400 mb-1">Number of rows to generate</label>
            <input
              type="number"
              min={1}
              max={1000}
              value={rowCount}
              onChange={(e) => setRowCount(Math.max(1, Math.min(1000, Number(e.target.value))))}
              className="w-full px-2.5 py-1.5 rounded bg-zinc-950 border border-zinc-800 focus:outline-none focus:border-sky-500"
            />
          </div>

          <label className="flex items-center gap-2 text-zinc-300 cursor-pointer">
            <input
              type="checkbox"
              checked={skipPk}
              onChange={(e) => setSkipPk(e.target.checked)}
              className="accent-sky-500"
            />
            <span>Skip Primary Key column (for auto-increment / default)</span>
          </label>

          {error && (
            <div className="p-2 rounded bg-red-500/10 border border-red-500/30 text-red-400 font-mono-code">
              {error}
            </div>
          )}

          <div className="pt-2 border-t border-zinc-800 flex justify-end gap-2">
            <button onClick={onClose} className="px-3 py-1.5 rounded text-zinc-400 hover:text-zinc-200 cursor-pointer">
              Cancel
            </button>
            <button
              onClick={handleSeed}
              disabled={seeding || targetCols.length === 0}
              className="px-3 py-1.5 rounded bg-amber-500 text-zinc-950 font-semibold hover:bg-amber-400 disabled:opacity-50 cursor-pointer"
            >
              {seeding ? `Seeding (${rowCount})...` : `Generate ${rowCount} Rows`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
