import { useState } from "react";
import { Upload, X } from "lucide-react";
import { executeQueryStream } from "../services/ipc";
import type { DbKind } from "../types/db";

interface ImportCsvModalProps {
  connectionId: string;
  kind: DbKind;
  schema: string;
  tableName: string;
  onClose: () => void;
  onImported: () => void;
}

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"' && line[i + 1] === '"') {
      cur += '"';
      i++;
    } else if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === "," && !inQuotes) {
      out.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

export function ImportCsvModal({
  connectionId,
  kind,
  schema,
  tableName,
  onClose,
  onImported,
}: ImportCsvModalProps) {
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<string[][]>([]);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
    if (lines.length < 2) {
      setError("CSV must contain a header row and at least 1 data row.");
      return;
    }
    setError(null);
    setHeaders(parseCsvLine(lines[0]));
    setRows(lines.slice(1).map(parseCsvLine));
  };

  const handleImport = async () => {
    if (headers.length === 0 || rows.length === 0) return;
    setImporting(true);
    setError(null);
    const q = kind === "mysql" ? "`" : '"';
    const tableRef =
      kind === "sqlite"
        ? `${q}${tableName}${q}`
        : kind === "mssql"
        ? `[${schema}].[${tableName}]`
        : `${q}${schema}${q}.${q}${tableName}${q}`;
    const colList = headers
      .map((h) => (kind === "mssql" ? `[${h.trim()}]` : `${q}${h.trim()}${q}`))
      .join(", ");

    try {
      for (const r of rows) {
        const vals = headers
          .map((_, i) => {
            const v = (r[i] ?? "").trim();
            if (v === "" || v.toUpperCase() === "NULL") return "NULL";
            if (/^-?\d+(\.\d+)?$/.test(v)) return v;
            return `'${v.replace(/'/g, "''")}'`;
          })
          .join(", ");
        const sql = `INSERT INTO ${tableRef} (${colList}) VALUES (${vals});`;
        await executeQueryStream(connectionId, crypto.randomUUID(), sql, 1, () => {});
      }
      onImported();
      onClose();
    } catch (err) {
      setError(String(err));
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4" onClick={onClose}>
      <div
        className="w-full max-w-xl rounded-lg border border-zinc-800 bg-zinc-900 shadow-2xl overflow-hidden text-xs"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-zinc-800 flex items-center justify-between">
          <div className="flex items-center gap-2 font-semibold text-sm">
            <Upload className="w-4 h-4 text-sky-400" />
            Import CSV → <span className="font-mono-code text-sky-400">{tableName}</span>
          </div>
          <button onClick={onClose} className="text-zinc-400 hover:text-zinc-200 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          <input
            type="file"
            accept=".csv,text/csv"
            onChange={handleFile}
            className="block w-full text-xs text-zinc-300 file:mr-3 file:py-1.5 file:px-3 file:rounded file:border-0 file:bg-sky-500/15 file:text-sky-400 hover:file:bg-sky-500/25 cursor-pointer"
          />

          {error && (
            <div className="p-2 rounded bg-red-500/10 border border-red-500/30 text-red-400 font-mono-code">
              {error}
            </div>
          )}

          {headers.length > 0 && (
            <div className="space-y-2">
              <div className="text-zinc-400">
                Detected <b>{headers.length}</b> columns and <b>{rows.length}</b> rows (previewing first 5):
              </div>
              <div className="max-h-48 overflow-auto border border-zinc-800 rounded bg-zinc-950 font-mono-code">
                <table className="w-full text-left border-collapse">
                  <thead className="bg-zinc-900 border-b border-zinc-800">
                    <tr>
                      {headers.map((h, i) => (
                        <th key={i} className="px-2 py-1 border-r border-zinc-800">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.slice(0, 5).map((r, ri) => (
                      <tr key={ri} className="border-b border-zinc-800/60">
                        {headers.map((_, ci) => (
                          <td key={ci} className="px-2 py-1 border-r border-zinc-800/60 truncate max-w-[140px]">
                            {r[ci] ?? ""}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="pt-2 border-t border-zinc-800 flex justify-end gap-2">
            <button onClick={onClose} className="px-3 py-1.5 rounded text-zinc-400 hover:text-zinc-200 cursor-pointer">
              Cancel
            </button>
            <button
              onClick={handleImport}
              disabled={importing || rows.length === 0}
              className="px-3 py-1.5 rounded bg-sky-500 text-zinc-950 font-semibold hover:bg-sky-400 disabled:opacity-50 cursor-pointer"
            >
              {importing ? `Importing (${rows.length})...` : `Import ${rows.length} Rows`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
