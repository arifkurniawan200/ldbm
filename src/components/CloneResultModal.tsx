import { useState } from "react";
import { ArrowRightLeft, X } from "lucide-react";
import { connectDb, executeQueryStream } from "../services/ipc";
import type { CellValue, ColumnMeta, ConnectionConfig, DbKind } from "../types/db";
import { formatCellText } from "./ResultGrid";

interface CloneResultModalProps {
  connections: ConnectionConfig[];
  activeConnId: string | null;
  defaultTableName: string;
  columns: ColumnMeta[];
  rows: CellValue[][];
  onClose: () => void;
  onSuccess: (msg: string) => void;
}

function mapColumnType(col: ColumnMeta, kind: DbKind): string {
  const dt = col.data_type.toLowerCase();
  if (dt.includes("int")) return kind === "postgres" ? "BIGINT" : "INTEGER";
  if (dt.includes("float") || dt.includes("double") || dt.includes("numeric") || dt.includes("decimal")) {
    return kind === "postgres" ? "DOUBLE PRECISION" : "REAL";
  }
  if (dt.includes("bool")) return kind === "sqlite" ? "INTEGER" : "BOOLEAN";
  return kind === "mysql" ? "TEXT" : kind === "mssql" ? "NVARCHAR(MAX)" : "TEXT";
}

function quoteIdent(id: string, kind: DbKind): string {
  if (kind === "mysql") return `\`${id.replace(/`/g, "``")}\``;
  if (kind === "mssql") return `[${id.replace(/]/g, "]]")}]`;
  return `"${id.replace(/"/g, '""')}"`;
}

function formatSqlLiteral(cell: CellValue | undefined): string {
  if (!cell || cell.type === "Null") return "NULL";
  if (cell.type === "Int" || cell.type === "Float") return String(cell.value);
  if (cell.type === "Bool") return cell.value ? "TRUE" : "FALSE";
  return `'${formatCellText(cell).replace(/'/g, "''")}'`;
}

export function CloneResultModal({
  connections,
  activeConnId,
  defaultTableName,
  columns,
  rows,
  onClose,
  onSuccess,
}: CloneResultModalProps) {
  const defaultTarget =
    connections.find((c) => c.id !== activeConnId)?.id ?? connections[0]?.id ?? "";
  const [targetConnId, setTargetConnId] = useState(defaultTarget);
  const [tableName, setTableName] = useState(defaultTableName);
  const [createTable, setCreateTable] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleClone = async () => {
    const target = connections.find((c) => c.id === targetConnId);
    if (!target || !tableName.trim()) return;

    setRunning(true);
    setError(null);
    try {
      await connectDb(target);
      const qTable = quoteIdent(tableName.trim(), target.kind);

      if (createTable) {
        const colDefs = columns
          .map((c) => `${quoteIdent(c.name, target.kind)} ${mapColumnType(c, target.kind)}`)
          .join(", ");
        const createSql =
          target.kind === "mssql"
            ? `IF OBJECT_ID(N'${tableName.trim()}', N'U') IS NULL CREATE TABLE ${qTable} (${colDefs});`
            : `CREATE TABLE IF NOT EXISTS ${qTable} (${colDefs});`;
        await executeQueryStream(target.id, crypto.randomUUID(), createSql, 100, () => {});
      }

      const colList = columns.map((c) => quoteIdent(c.name, target.kind)).join(", ");
      const batchSize = 50;
      for (let i = 0; i < rows.length; i += batchSize) {
        const batch = rows.slice(i, i + batchSize);
        const valuesSql = batch
          .map((r) => `(${columns.map((_, idx) => formatSqlLiteral(r[idx])).join(", ")})`)
          .join(", ");
        const insertSql = `INSERT INTO ${qTable} (${colList}) VALUES ${valuesSql};`;
        await executeQueryStream(target.id, crypto.randomUUID(), insertSql, 100, () => {});
      }

      onSuccess(`Cloned ${rows.length} row(s) into ${target.name} → ${tableName.trim()}`);
      onClose();
    } catch (err) {
      setError(String(err));
    } finally {
      setRunning(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-lg border border-zinc-800 bg-zinc-900 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-zinc-800 flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
            <ArrowRightLeft className="w-4 h-4 text-sky-400" />
            <span>Clone Result to Another DB</span>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded hover:bg-zinc-800 text-zinc-400 hover:text-zinc-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3 text-xs">
          <div className="text-zinc-400">
            Menyalin <b>{rows.length}</b> baris ({columns.length} kolom) langsung ke koneksi tujuan.
          </div>

          <div className="space-y-1">
            <label className="text-zinc-400 block">Target Connection</label>
            <select
              value={targetConnId}
              onChange={(e) => setTargetConnId(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded bg-zinc-950 border border-zinc-800 text-zinc-100"
            >
              {connections.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.kind} • {c.env})
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label className="text-zinc-400 block">Target Table Name</label>
            <input
              value={tableName}
              onChange={(e) => setTableName(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded bg-zinc-950 border border-zinc-800 font-mono-code text-zinc-100 focus:outline-none focus:border-sky-500"
            />
          </div>

          <label className="flex items-center gap-2 text-zinc-300 cursor-pointer">
            <input
              type="checkbox"
              checked={createTable}
              onChange={(e) => setCreateTable(e.target.checked)}
            />
            <span>Auto-create table if not exists</span>
          </label>

          {error && (
            <div className="p-2 rounded bg-red-500/10 border border-red-500/30 text-red-400 font-mono-code whitespace-pre-wrap">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              onClick={onClose}
              className="px-3 py-1.5 rounded border border-zinc-800 text-zinc-300 hover:bg-zinc-800 cursor-pointer"
            >
              Cancel
            </button>
            <button
              onClick={handleClone}
              disabled={running || !targetConnId || !tableName.trim()}
              className="px-3 py-1.5 rounded bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-zinc-950 font-semibold cursor-pointer"
            >
              {running ? "Cloning..." : `Clone ${rows.length} Rows`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
