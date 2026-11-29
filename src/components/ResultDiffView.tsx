import { useMemo, useState } from "react";
import { GitCompare, CheckCircle2 } from "lucide-react";
import type { CellValue, ColumnMeta } from "../types/db";
import { formatCellText } from "./ResultGrid";

export interface ComparableTab {
  id: string;
  title: string;
  columns: ColumnMeta[];
  rows: CellValue[][];
}

interface ResultDiffViewProps {
  activeTab: ComparableTab;
  otherTabs: ComparableTab[];
  selectedOtherId: string | null;
  onSelectOtherId: (id: string) => void;
}

type RowStatus = "same" | "changed" | "added" | "removed";

interface DiffRow {
  rowNumber: number;
  status: RowStatus;
  baseRow?: CellValue[];
  otherRow?: CellValue[];
}

export function ResultDiffView({
  activeTab,
  otherTabs,
  selectedOtherId,
  onSelectOtherId,
}: ResultDiffViewProps) {
  const [onlyDiffs, setOnlyDiffs] = useState(false);

  const otherTab = useMemo(
    () => otherTabs.find((t) => t.id === selectedOtherId) ?? otherTabs[0] ?? null,
    [otherTabs, selectedOtherId]
  );

  const diffResult = useMemo(() => {
    if (!otherTab) return null;
    const maxRows = Math.max(activeTab.rows.length, otherTab.rows.length);
    const cols = activeTab.columns.length >= otherTab.columns.length ? activeTab.columns : otherTab.columns;

    const entries: DiffRow[] = [];
    let added = 0;
    let removed = 0;
    let changed = 0;
    let same = 0;

    for (let i = 0; i < maxRows; i++) {
      const a = activeTab.rows[i];
      const b = otherTab.rows[i];
      if (!a && b) {
        removed += 1;
        entries.push({ rowNumber: i + 1, status: "removed", otherRow: b });
      } else if (a && !b) {
        added += 1;
        entries.push({ rowNumber: i + 1, status: "added", baseRow: a });
      } else if (a && b) {
        const len = Math.max(a.length, b.length);
        let isDiff = false;
        for (let c = 0; c < len; c++) {
          const va = a[c] ? formatCellText(a[c]) : "";
          const vb = b[c] ? formatCellText(b[c]) : "";
          if (va !== vb) {
            isDiff = true;
            break;
          }
        }
        if (isDiff) {
          changed += 1;
          entries.push({ rowNumber: i + 1, status: "changed", baseRow: a, otherRow: b });
        } else {
          same += 1;
          entries.push({ rowNumber: i + 1, status: "same", baseRow: a, otherRow: b });
        }
      }
    }

    return { cols, entries, added, removed, changed, same };
  }, [activeTab, otherTab]);

  if (activeTab.columns.length === 0) {
    return (
      <div className="h-full flex items-center justify-center text-xs text-zinc-500">
        Jalankan query di tab aktif terlebih dahulu untuk membandingkan hasil.
      </div>
    );
  }

  if (otherTabs.length === 0) {
    return (
      <div className="h-full flex flex-col items-center justify-center gap-2 text-xs text-zinc-500 p-4 text-center">
        <GitCompare className="w-6 h-6 text-zinc-600" />
        <div>Belum ada tab lain yang memiliki hasil query.</div>
        <div className="text-[11px] text-zinc-600">
          Buka tab baru, jalankan query pembanding, lalu kembali ke tab ini untuk melihat diff.
        </div>
      </div>
    );
  }

  const visibleEntries =
    diffResult?.entries.filter((e) => (!onlyDiffs ? true : e.status !== "same")) ?? [];

  return (
    <div className="h-full flex flex-col min-h-0">
      <div className="px-3 py-1.5 border-b border-zinc-800 bg-zinc-900/40 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
        <div className="flex items-center gap-2">
          <span className="text-zinc-400">Compare</span>
          <span className="px-2 py-0.5 rounded bg-zinc-800 text-zinc-200 font-medium">
            {activeTab.title} ({activeTab.rows.length})
          </span>
          <span className="text-zinc-500">vs</span>
          <select
            value={otherTab?.id ?? ""}
            onChange={(e) => onSelectOtherId(e.target.value)}
            className="px-2 py-0.5 rounded bg-zinc-950 border border-zinc-800 text-zinc-200"
          >
            {otherTabs.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title} ({t.rows.length} rows)
              </option>
            ))}
          </select>
        </div>

        {diffResult && (
          <div className="flex items-center gap-2">
            <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 font-mono-code text-[11px]">
              +{diffResult.added} added
            </span>
            <span className="px-1.5 py-0.5 rounded bg-red-500/15 text-red-400 font-mono-code text-[11px]">
              -{diffResult.removed} removed
            </span>
            <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 font-mono-code text-[11px]">
              ~{diffResult.changed} changed
            </span>
            <span className="px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-400 font-mono-code text-[11px]">
              ={diffResult.same} same
            </span>
            <label className="flex items-center gap-1 text-zinc-300 cursor-pointer ml-1">
              <input
                type="checkbox"
                checked={onlyDiffs}
                onChange={(e) => setOnlyDiffs(e.target.checked)}
              />
              <span>Only diffs</span>
            </label>
          </div>
        )}
      </div>

      {diffResult && visibleEntries.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-2 text-xs text-emerald-400">
          <CheckCircle2 className="w-6 h-6" />
          <span>Tidak ada perbedaan antara kedua hasil query.</span>
        </div>
      ) : (
        <div className="flex-1 overflow-auto font-mono-code text-xs">
          <table className="w-full border-collapse">
            <thead className="sticky top-0 bg-zinc-900/95 border-b border-zinc-800 text-zinc-300">
              <tr>
                <th className="px-2 py-1.5 text-right border-r border-zinc-800 w-12">#</th>
                <th className="px-2 py-1.5 text-left border-r border-zinc-800 w-20">Status</th>
                {diffResult?.cols.map((c, idx) => (
                  <th key={`${c.name}-${idx}`} className="px-2.5 py-1.5 text-left border-r border-zinc-800">
                    {c.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visibleEntries.slice(0, 2000).map((entry) => {
                const rowBg =
                  entry.status === "added"
                    ? "bg-emerald-500/10 text-emerald-200"
                    : entry.status === "removed"
                    ? "bg-red-500/10 text-red-200"
                    : entry.status === "changed"
                    ? "bg-amber-500/10 text-zinc-200"
                    : "text-zinc-400 hover:bg-zinc-900/60";
                return (
                  <tr key={entry.rowNumber} className={`border-b border-zinc-800/60 ${rowBg}`}>
                    <td className="px-2 py-1 text-right border-r border-zinc-800/60 text-zinc-500">
                      {entry.rowNumber}
                    </td>
                    <td className="px-2 py-1 border-r border-zinc-800/60 uppercase text-[10px] font-semibold">
                      {entry.status}
                    </td>
                    {diffResult?.cols.map((_, cIdx) => {
                      const aCell = entry.baseRow?.[cIdx];
                      const bCell = entry.otherRow?.[cIdx];
                      const aStr = aCell ? formatCellText(aCell) : "";
                      const bStr = bCell ? formatCellText(bCell) : "";
                      const isCellDiff = entry.status === "changed" && aStr !== bStr;

                      return (
                        <td
                          key={cIdx}
                          className={`px-2.5 py-1 border-r border-zinc-800/60 max-w-xs truncate ${
                            isCellDiff ? "bg-amber-500/20 text-amber-200 font-semibold" : ""
                          }`}
                          title={isCellDiff ? `Baseline: ${bStr} → Current: ${aStr}` : aStr || bStr}
                        >
                          {entry.status === "removed" ? (
                            <span className="line-through opacity-80">{bStr}</span>
                          ) : isCellDiff ? (
                            <span>
                              <span className="text-red-400 line-through mr-1.5">{bStr || "∅"}</span>
                              <span className="text-emerald-300">{aStr || "∅"}</span>
                            </span>
                          ) : (
                            aStr
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
