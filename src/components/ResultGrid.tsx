import { useEffect, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import type { CellValue, ColumnMeta, PendingCellEdit } from "../types/db";

interface ResultGridProps {
  columns: ColumnMeta[];
  rows: CellValue[][];
  selectedRowIdx: number | null;
  onSelectRow: (idx: number) => void;
  editable?: boolean;
  sourceTable?: string;
  pendingEdits?: PendingCellEdit[];
  onStageEdit?: (edit: PendingCellEdit) => void;
  sortCol?: string | null;
  sortDir?: "asc" | "desc";
  onSortColumn?: (colName: string) => void;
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
  editable = false,
  sourceTable,
  pendingEdits = [],
  onStageEdit,
  sortCol = null,
  sortDir = "asc",
  onSortColumn,
}: ResultGridProps) {
  const parentRef = useRef<HTMLDivElement>(null);
  const [editingCell, setEditingCell] = useState<{ rowIdx: number; colIdx: number } | null>(null);
  const [draftValue, setDraftValue] = useState("");
  const [ctxMenu, setCtxMenu] = useState<{
    x: number;
    y: number;
    rowIdx: number;
    colIdx: number;
  } | null>(null);

  useEffect(() => {
    if (!ctxMenu) return;
    const close = () => setCtxMenu(null);
    window.addEventListener("click", close);
    return () => window.removeEventListener("click", close);
  }, [ctxMenu]);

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

  const getPendingEdit = (rowIdx: number, colIdx: number) =>
    pendingEdits.find((e) => e.rowIdx === rowIdx && e.colIdx === colIdx);

  const commitCellDraft = (rowIdx: number, colIdx: number) => {
    if (onStageEdit && columns[colIdx]) {
      onStageEdit({
        rowIdx,
        colIdx,
        columnName: columns[colIdx].name,
        newValue: draftValue,
      });
    }
    setEditingCell(null);
  };

  const copyRowJson = (rowIdx: number) => {
    const obj: Record<string, unknown> = {};
    columns.forEach((col, i) => {
      const c = rows[rowIdx]?.[i];
      obj[col.name] = !c || c.type === "Null" ? null : c.type === "Bool" || c.type === "Int" || c.type === "Float" ? c.value : formatCellText(c);
    });
    navigator.clipboard.writeText(JSON.stringify(obj, null, 2));
  };

  const copyRowSqlInsert = (rowIdx: number) => {
    const tbl = sourceTable || "table_name";
    const colsStr = columns.map((c) => `"${c.name}"`).join(", ");
    const vals = columns
      .map((_, i) => {
        const c = rows[rowIdx]?.[i];
        if (!c || c.type === "Null") return "NULL";
        if (c.type === "Int" || c.type === "Float" || c.type === "Bool") return String(c.value);
        return `'${formatCellText(c).replace(/'/g, "''")}'`;
      })
      .join(", ");
    navigator.clipboard.writeText(`INSERT INTO "${tbl}" (${colsStr}) VALUES (${vals});`);
  };

  return (
    <div ref={parentRef} className="h-full w-full overflow-auto font-mono-code text-xs relative">
      <div style={{ minWidth: `${Math.max(columns.length * 150 + 48, 600)}px` }}>
        {/* Sticky Header */}
        <div className="sticky top-0 z-10 flex border-b border-zinc-800 bg-zinc-900/95 backdrop-blur font-semibold text-zinc-300">
          <div className="w-12 shrink-0 px-2 py-1.5 border-r border-zinc-800 text-zinc-500 text-right">
            #
          </div>
          {columns.map((col, idx) => (
            <div
              key={`${col.name}-${idx}`}
              onClick={() => onSortColumn?.(col.name)}
              className={`w-40 shrink-0 px-2.5 py-1.5 border-r border-zinc-800 truncate flex items-center justify-between gap-1 ${
                onSortColumn ? "cursor-pointer hover:bg-zinc-800/70" : ""
              }`}
              title={`${col.name} (${col.data_type})`}
            >
              <span className="truncate flex items-center gap-1">
                {col.name}
                {sortCol === col.name && (
                  <span className="text-sky-400 text-[10px]">
                    {sortDir === "asc" ? "▲" : "▼"}
                  </span>
                )}
              </span>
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
                {row.map((cell, colIdx) => {
                  const isEditing =
                    editingCell?.rowIdx === virtualRow.index && editingCell?.colIdx === colIdx;
                  const pending = getPendingEdit(virtualRow.index, colIdx);

                  return (
                    <div
                      key={colIdx}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        onSelectRow(virtualRow.index);
                        setCtxMenu({
                          x: e.clientX,
                          y: e.clientY,
                          rowIdx: virtualRow.index,
                          colIdx,
                        });
                      }}
                      onDoubleClick={(e) => {
                        if (!editable) return;
                        e.stopPropagation();
                        setEditingCell({ rowIdx: virtualRow.index, colIdx });
                        setDraftValue(
                          pending
                            ? pending.newValue
                            : cell.type === "Null"
                            ? ""
                            : formatCellText(cell)
                        );
                      }}
                      title={editable ? "Double-click to edit, Right-click for options" : "Right-click for options"}
                      className={`w-40 shrink-0 px-2.5 py-1 border-r border-zinc-800/70 truncate ${
                        pending ? "bg-amber-500/15 text-amber-300" : ""
                      }`}
                    >
                      {isEditing ? (
                        <input
                          autoFocus
                          value={draftValue}
                          onChange={(e) => setDraftValue(e.target.value)}
                          onBlur={() => commitCellDraft(virtualRow.index, colIdx)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              commitCellDraft(virtualRow.index, colIdx);
                            } else if (e.key === "Escape") {
                              setEditingCell(null);
                            }
                          }}
                          className="w-full px-1 py-0 bg-zinc-950 border border-sky-500 rounded text-zinc-100 focus:outline-none"
                        />
                      ) : pending ? (
                        <span>{pending.newValue}</span>
                      ) : cell.type === "Null" ? (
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
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>

      {/* Right-Click Context Menu */}
      {ctxMenu && (
        <div
          style={{ left: ctxMenu.x, top: ctxMenu.y }}
          className="fixed z-50 w-48 rounded-md border border-zinc-800 bg-zinc-900 shadow-2xl py-1 text-xs font-sans"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            onClick={() => {
              const cell = rows[ctxMenu.rowIdx]?.[ctxMenu.colIdx];
              if (cell) navigator.clipboard.writeText(formatCellText(cell));
              setCtxMenu(null);
            }}
            className="w-full text-left px-3 py-1.5 hover:bg-zinc-800 text-zinc-200 cursor-pointer"
          >
            Copy Cell Value
          </button>
          <button
            onClick={() => {
              copyRowJson(ctxMenu.rowIdx);
              setCtxMenu(null);
            }}
            className="w-full text-left px-3 py-1.5 hover:bg-zinc-800 text-zinc-200 cursor-pointer"
          >
            Copy Row as JSON
          </button>
          <button
            onClick={() => {
              copyRowSqlInsert(ctxMenu.rowIdx);
              setCtxMenu(null);
            }}
            className="w-full text-left px-3 py-1.5 hover:bg-zinc-800 text-zinc-200 cursor-pointer"
          >
            Copy Row as SQL INSERT
          </button>
          {editable && onStageEdit && columns[ctxMenu.colIdx] && (
            <>
              <div className="my-1 border-t border-zinc-800" />
              <button
                onClick={() => {
                  onStageEdit({
                    rowIdx: ctxMenu.rowIdx,
                    colIdx: ctxMenu.colIdx,
                    columnName: columns[ctxMenu.colIdx].name,
                    newValue: "NULL",
                  });
                  setCtxMenu(null);
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-amber-500/15 text-amber-300 cursor-pointer"
              >
                Set Cell to NULL
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
