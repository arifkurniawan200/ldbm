import { useRef } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import type { CellValue, ColumnMeta } from "../types/db";

interface ResultGridProps {
  columns: ColumnMeta[];
  rows: CellValue[][];
  selectedRowIdx: number | null;
  onSelectRow: (idx: number) => void;
}

export function formatCellText(cell: CellValue): string {
  switch (cell.type) {
    case "Null":
      return "NULL";
    case "Bool":
      return cell.value ? "true" : "false";
    case "Int":
    case "Float":
      return String(cell.value);
    case "Text":
    case "Bytes":
      return cell.value;
  }
}

export function ResultGrid({
  columns,
  rows,
  selectedRowIdx,
  onSelectRow,
}: ResultGridProps) {
  const parentRef = useRef<HTMLDivElement>(null);

  const rowVirtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 28,
    overscan: 15,
  });

  if (columns.length === 0) {
    return (
      <div className="h-full flex items-center justify-center text-xs text-zinc-500">
        Run a query (Ctrl+Enter) or click a table in the sidebar to view data.
      </div>
    );
  }

  return (
    <div ref={parentRef} className="h-full w-full overflow-auto font-mono-code text-xs">
      <div style={{ minWidth: `${Math.max(columns.length * 150 + 48, 600)}px` }}>
        {/* Sticky Header */}
        <div className="sticky top-0 z-10 flex border-b border-zinc-800 bg-zinc-900/95 backdrop-blur font-semibold text-zinc-300">
          <div className="w-12 shrink-0 px-2 py-1.5 border-r border-zinc-800 text-zinc-500 text-right">
            #
          </div>
          {columns.map((col, idx) => (
            <div
              key={`${col.name}-${idx}`}
              className="w-40 shrink-0 px-2.5 py-1.5 border-r border-zinc-800 truncate flex items-center justify-between gap-1"
              title={`${col.name} (${col.data_type})`}
            >
              <span className="truncate">{col.name}</span>
              <span className="text-[10px] font-normal text-zinc-500 shrink-0">
                {col.data_type}
              </span>
            </div>
          ))}
        </div>

        {/* Virtualized Rows */}
        <div
          style={{
            height: `${rowVirtualizer.getTotalSize()}px`,
            position: "relative",
          }}
        >
          {rowVirtualizer.getVirtualItems().map((virtualRow) => {
            const row = rows[virtualRow.index];
            const isSelected = selectedRowIdx === virtualRow.index;
            return (
              <div
                key={virtualRow.index}
                onClick={() => onSelectRow(virtualRow.index)}
                style={{
                  position: "absolute",
                  top: 0,
                  left: 0,
                  width: "100%",
                  height: `${virtualRow.size}px`,
                  transform: `translateY(${virtualRow.start}px)`,
                }}
                className={`flex items-center border-b border-zinc-800/70 cursor-pointer ${
                  isSelected
                    ? "bg-sky-500/15 text-zinc-100"
                    : "hover:bg-zinc-900/70 text-zinc-300"
                }`}
              >
                <div className="w-12 shrink-0 px-2 py-1 border-r border-zinc-800/70 text-zinc-500 text-right tabular-nums">
                  {virtualRow.index + 1}
                </div>
                {row.map((cell, colIdx) => (
                  <div
                    key={colIdx}
                    className="w-40 shrink-0 px-2.5 py-1 border-r border-zinc-800/70 truncate"
                  >
                    {cell.type === "Null" ? (
                      <span className="italic text-[11px] px-1 py-0.5 rounded bg-zinc-800 text-zinc-400">
                        NULL
                      </span>
                    ) : cell.type === "Int" || cell.type === "Float" ? (
                      <span className="tabular-nums text-amber-300">{cell.value}</span>
                    ) : cell.type === "Bool" ? (
                      <span className="text-sky-400">{String(cell.value)}</span>
                    ) : (
                      <span>{cell.value}</span>
                    )}
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
