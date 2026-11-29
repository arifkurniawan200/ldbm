import { useMemo } from "react";
import { BarChart3, X } from "lucide-react";
import type { CellValue, ColumnMeta } from "../types/db";
import { formatCellText } from "./ResultGrid";

interface ColumnStatsModalProps {
  column: ColumnMeta;
  colIdx: number;
  rows: CellValue[][];
  onClose: () => void;
}

export function ColumnStatsModal({ column, colIdx, rows, onClose }: ColumnStatsModalProps) {
  const stats = useMemo(() => {
    const total = rows.length;
    let nullCount = 0;
    const freq = new Map<string, number>();
    let numCount = 0;
    let numSum = 0;
    let numMin = Infinity;
    let numMax = -Infinity;

    for (const row of rows) {
      const cell = row[colIdx];
      if (!cell || cell.type === "Null") {
        nullCount += 1;
        continue;
      }
      const txt = formatCellText(cell);
      freq.set(txt, (freq.get(txt) ?? 0) + 1);

      if (cell.type === "Int" || cell.type === "Float") {
        const n = Number(cell.value);
        if (!Number.isNaN(n)) {
          numCount += 1;
          numSum += n;
          if (n < numMin) numMin = n;
          if (n > numMax) numMax = n;
        }
      }
    }

    const nonNull = total - nullCount;
    const distinct = freq.size;
    const topValues = Array.from(freq.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6);

    return {
      total,
      nullCount,
      nonNull,
      nullPct: total > 0 ? ((nullCount / total) * 100).toFixed(1) : "0.0",
      distinct,
      isNumeric: numCount > 0,
      numMin: numCount > 0 ? numMin : null,
      numMax: numCount > 0 ? numMax : null,
      numAvg: numCount > 0 ? (numSum / numCount).toFixed(2) : null,
      topValues,
    };
  }, [rows, colIdx]);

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
            <BarChart3 className="w-4 h-4 text-sky-400" />
            <span>Column Profile: {column.name}</span>
            <span className="text-[11px] font-mono-code text-zinc-500 font-normal">
              ({column.data_type})
            </span>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded hover:bg-zinc-800 text-zinc-400 hover:text-zinc-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-4 text-xs">
          <div className="grid grid-cols-2 gap-2">
            <div className="p-2.5 rounded bg-zinc-950 border border-zinc-800">
              <div className="text-zinc-500">Total / Non-Null</div>
              <div className="text-sm font-semibold text-zinc-100 font-mono-code mt-0.5">
                {stats.total.toLocaleString()} / {stats.nonNull.toLocaleString()}
              </div>
            </div>
            <div className="p-2.5 rounded bg-zinc-950 border border-zinc-800">
              <div className="text-zinc-500">Nulls</div>
              <div className="text-sm font-semibold text-amber-300 font-mono-code mt-0.5">
                {stats.nullCount.toLocaleString()} ({stats.nullPct}%)
              </div>
            </div>
            <div className="p-2.5 rounded bg-zinc-950 border border-zinc-800">
              <div className="text-zinc-500">Distinct Values</div>
              <div className="text-sm font-semibold text-sky-400 font-mono-code mt-0.5">
                {stats.distinct.toLocaleString()}
              </div>
            </div>
            {stats.isNumeric && (
              <div className="p-2.5 rounded bg-zinc-950 border border-zinc-800">
                <div className="text-zinc-500">Avg</div>
                <div className="text-sm font-semibold text-emerald-400 font-mono-code mt-0.5">
                  {stats.numAvg}
                </div>
              </div>
            )}
          </div>

          {stats.isNumeric && (
            <div className="p-2.5 rounded bg-zinc-950 border border-zinc-800 flex items-center justify-between font-mono-code">
              <span>
                Min: <b className="text-zinc-100">{stats.numMin}</b>
              </span>
              <span>
                Max: <b className="text-zinc-100">{stats.numMax}</b>
              </span>
            </div>
          )}

          <div className="space-y-1.5">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
              Top Frequent Values
            </div>
            {stats.topValues.length === 0 ? (
              <div className="text-zinc-500 italic">All values are NULL.</div>
            ) : (
              <div className="space-y-1.5">
                {stats.topValues.map(([val, count]) => {
                  const pct = stats.nonNull > 0 ? Math.round((count / stats.nonNull) * 100) : 0;
                  return (
                    <div key={val} className="space-y-0.5">
                      <div className="flex justify-between font-mono-code text-[11px]">
                        <span className="truncate max-w-[260px] text-zinc-200" title={val}>
                          {val}
                        </span>
                        <span className="text-zinc-400 tabular-nums">
                          {count} ({pct}%)
                        </span>
                      </div>
                      <div className="h-1.5 rounded bg-zinc-800 overflow-hidden">
                        <div className="h-full bg-sky-500" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
