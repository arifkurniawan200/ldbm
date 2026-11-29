import { useEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import type { CellValue, ColumnMeta, ForeignKeyRelation, PendingCellEdit } from "../types/db";

type HighlightColor = "amber" | "emerald" | "sky" | "red";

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
  foreignKeys?: ForeignKeyRelation[];
  onJumpForeignKey?: (toTable: string, toColumn: string, value: CellValue) => void;
  onProfileColumn?: (colIdx: number) => void;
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

const HIGHLIGHT_CLASSES: Record<HighlightColor, string> = {
  amber: "bg-amber-500/20 border-l-2 border-l-amber-400 text-amber-100",
  emerald: "bg-emerald-500/20 border-l-2 border-l-emerald-400 text-emerald-100",
  sky: "bg-sky-500/20 border-l-2 border-l-sky-400 text-sky-100",
  red: "bg-red-500/20 border-l-2 border-l-red-400 text-red-100",
};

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
  foreignKeys = [],
  onJumpForeignKey,
  onProfileColumn,
}: ResultGridProps) {
  const parentRef = useRef<HTMLDivElement>(null);
  const [editingCell, setEditingCell] = useState<{ rowIdx: number; colIdx: number } | null>(null);
  const [draftValue, setDraftValue] = useState("");
  const [colOrder, setColOrder] = useState<number[]>([]);
  const [colWidths, setColWidths] = useState<Record<number, number>>({});
  const [dragColIdx, setDragColIdx] = useState<number | null>(null);
  const [pinnedCols, setPinnedCols] = useState<number[]>([]);
  const [hiddenCols, setHiddenCols] = useState<number[]>([]);
  const [rowHighlights, setRowHighlights] = useState<Record<number, HighlightColor>>({});
  const [ctxMenu, setCtxMenu] = useState<{
    x: number;
    y: number;
    rowIdx: number;
    colIdx: number;
  } | null>(null);
  const [headerMenu, setHeaderMenu] = useState<{
    x: number;
    y: number;
    colIdx: number;
  } | null>(null);

  const fkByCol = useMemo(() => {
    const map: Record<string, ForeignKeyRelation> = {};
    if (foreignKeys.length === 0) return map;
    for (const col of columns) {
      const exact = sourceTable
        ? foreignKeys.find(
            (fk) =>
              fk.from_table.toLowerCase() === sourceTable.toLowerCase() &&
              fk.from_column.toLowerCase() === col.name.toLowerCase()
          )
        : foreignKeys.find((fk) => fk.from_column.toLowerCase() === col.name.toLowerCase());
      if (exact) {
        map[col.name] = exact;
      }
    }
    return map;
  }, [foreignKeys, columns, sourceTable]);

  useEffect(() => {
    setColOrder(columns.map((_, i) => i));
    setColWidths({});
    setPinnedCols([]);
    setHiddenCols([]);
    setRowHighlights({});
  }, [columns]);

  useEffect(() => {
    if (!ctxMenu && !headerMenu) return;
    const close = () => {
      setCtxMenu(null);
      setHeaderMenu(null);
    };
    window.addEventListener("click", close);
    return () => window.removeEventListener("click", close);
  }, [ctxMenu, headerMenu]);

  const orderedIndices = useMemo(() => {
    const base = colOrder.length === columns.length ? colOrder : columns.map((_, i) => i);
    const visible = base.filter((idx) => !hiddenCols.includes(idx));
    const pinned = visible.filter((idx) => pinnedCols.includes(idx));
    const unpinned = visible.filter((idx) => !pinnedCols.includes(idx));
    return [...pinned, ...unpinned];
  }, [colOrder, columns, hiddenCols, pinnedCols]);

  const pinnedLeftMap = useMemo(() => {
    const map: Record<number, number> = {};
    let left = 48;
    for (const idx of orderedIndices) {
      if (pinnedCols.includes(idx)) {
        map[idx] = left;
        left += colWidths[idx] ?? 160;
      }
    }
    return map;
  }, [orderedIndices, pinnedCols, colWidths]);

  const totalWidth = useMemo(
    () => 48 + orderedIndices.reduce((sum, idx) => sum + (colWidths[idx] ?? 160), 0),
    [orderedIndices, colWidths]
  );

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

  const startResize = (origColIdx: number, startX: number) => {
    const startW = colWidths[origColIdx] ?? 160;
    const onMove = (ev: MouseEvent) => {
      const nextW = Math.max(70, Math.min(600, startW + (ev.clientX - startX)));
      setColWidths((prev) => ({ ...prev, [origColIdx]: nextW }));
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const handleDropColumn = (targetPos: number) => {
    if (dragColIdx === null || dragColIdx === targetPos) return;
    setColOrder((prev) => {
      const next = [...prev];
      const [moved] = next.splice(dragColIdx, 1);
      next.splice(targetPos, 0, moved);
      return next;
    });
    setDragColIdx(null);
  };

  const copyRowJson = (rowIdx: number) => {
    const obj: Record<string, unknown> = {};
    columns.forEach((col, i) => {
      const c = rows[rowIdx]?.[i];
      obj[col.name] =
        !c || c.type === "Null"
          ? null
          : c.type === "Bool" || c.type === "Int" || c.type === "Float"
          ? c.value
          : formatCellText(c);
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
      <div style={{ minWidth: `${Math.max(totalWidth, 600)}px` }}>
        {/* Sticky Draggable & Resizable Header */}
        <div className="sticky top-0 z-20 flex border-b border-zinc-800 bg-zinc-900/95 backdrop-blur font-semibold text-zinc-300">
          <div className="sticky left-0 z-30 bg-zinc-900 w-12 shrink-0 px-2 py-1.5 border-r border-zinc-800 text-zinc-500 text-right">
            #
          </div>
          {orderedIndices.map((origIdx, posIdx) => {
            const col = columns[origIdx];
            const w = colWidths[origIdx] ?? 160;
            const isPinned = pinnedCols.includes(origIdx);
            const stickyStyle = isPinned
              ? { width: `${w}px`, position: "sticky" as const, left: `${pinnedLeftMap[origIdx]}px`, zIndex: 25 }
              : { width: `${w}px` };
            return (
              <div
                key={`${col.name}-${origIdx}`}
                draggable
                onDragStart={() => setDragColIdx(posIdx)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => handleDropColumn(posIdx)}
                onClick={() => onSortColumn?.(col.name)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setCtxMenu(null);
                  setHeaderMenu({ x: e.clientX, y: e.clientY, colIdx: origIdx });
                }}
                style={stickyStyle}
                className={`relative shrink-0 px-2.5 py-1.5 border-r border-zinc-800 truncate flex items-center justify-between gap-1 ${
                  isPinned ? "bg-zinc-900 border-r-sky-500/40" : ""
                } ${onSortColumn ? "cursor-pointer hover:bg-zinc-800/70" : "cursor-grab"}`}
                title={`${col.name} (${col.data_type}) — Right-click header for Stats/Pin/Hide, drag to reorder`}
              >
                <span className="truncate flex items-center gap-1">
                  {isPinned && <span className="text-sky-400 text-[10px]">📌</span>}
                  {col.name}
                  {fkByCol[col.name] && (
                    <span
                      className="text-[9px] px-1 rounded bg-sky-500/15 text-sky-400 border border-sky-500/30 font-normal"
                      title={`FK → ${fkByCol[col.name].to_table}.${fkByCol[col.name].to_column}`}
                    >
                      FK
                    </span>
                  )}
                  {sortCol === col.name && (
                    <span className="text-sky-400 text-[10px]">
                      {sortDir === "asc" ? "▲" : "▼"}
                    </span>
                  )}
                </span>
                <span className="text-[10px] font-normal text-zinc-500 shrink-0 pr-1">
                  {col.data_type}
                </span>
                <div
                  onMouseDown={(e) => {
                    e.stopPropagation();
                    e.preventDefault();
                    startResize(origIdx, e.clientX);
                  }}
                  onClick={(e) => e.stopPropagation()}
                  className="absolute right-0 top-0 bottom-0 w-1.5 cursor-col-resize hover:bg-sky-500/60"
                />
              </div>
            );
          })}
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
            const highlight = rowHighlights[virtualRow.index];
            const rowBgClass = highlight
              ? HIGHLIGHT_CLASSES[highlight]
              : isSelected
              ? "bg-sky-500/15 text-zinc-100"
              : "hover:bg-zinc-900/70 text-zinc-300";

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
                className={`flex items-center border-b border-zinc-800/70 cursor-pointer ${rowBgClass}`}
              >
                <div className="sticky left-0 z-10 bg-zinc-950 w-12 shrink-0 px-2 py-1 border-r border-zinc-800/70 text-zinc-500 text-right tabular-nums">
                  {virtualRow.index + 1}
                </div>
                {orderedIndices.map((colIdx) => {
                  const cell = row[colIdx];
                  const w = colWidths[colIdx] ?? 160;
                  const colName = columns[colIdx]?.name ?? "";
                  const fk = fkByCol[colName];
                  const isPinned = pinnedCols.includes(colIdx);
                  const stickyCellStyle = isPinned
                    ? { width: `${w}px`, position: "sticky" as const, left: `${pinnedLeftMap[colIdx]}px`, zIndex: 10 }
                    : { width: `${w}px` };
                  const isEditing =
                    editingCell?.rowIdx === virtualRow.index && editingCell?.colIdx === colIdx;
                  const pending = getPendingEdit(virtualRow.index, colIdx);

                  return (
                    <div
                      key={colIdx}
                      style={stickyCellStyle}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        onSelectRow(virtualRow.index);
                        setHeaderMenu(null);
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
                            : !cell || cell.type === "Null"
                            ? ""
                            : formatCellText(cell)
                        );
                      }}
                      title={
                        fk
                          ? `FK → ${fk.to_table}.${fk.to_column} (Click ↗ or Right-click to jump)`
                          : editable
                          ? "Double-click to edit, Right-click for options"
                          : "Right-click for options"
                      }
                      className={`group shrink-0 px-2.5 py-1 border-r border-zinc-800/70 flex items-center justify-between gap-1 ${
                        isPinned ? "bg-zinc-950 border-r-sky-500/30" : ""
                      } ${pending ? "bg-amber-500/15 text-amber-300" : ""}`}
                    >
                      <div className="truncate flex-1">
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
                        ) : !cell || cell.type === "Null" ? (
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
                      {fk && cell && cell.type !== "Null" && !isEditing && !pending && onJumpForeignKey && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onJumpForeignKey(fk.to_table, fk.to_column, cell);
                          }}
                          className="opacity-0 group-hover:opacity-100 px-1 rounded bg-sky-500/20 hover:bg-sky-500/40 text-sky-300 text-[10px] shrink-0 cursor-pointer transition-opacity"
                          title={`Jump to ${fk.to_table}.${fk.to_column} = ${formatCellText(cell)}`}
                        >
                          ↗
                        </button>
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
          className="fixed z-50 w-52 rounded-md border border-zinc-800 bg-zinc-900 shadow-2xl py-1 text-xs font-sans"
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

          {onProfileColumn && (
            <button
              onClick={() => {
                onProfileColumn(ctxMenu.colIdx);
                setCtxMenu(null);
              }}
              className="w-full text-left px-3 py-1.5 hover:bg-zinc-800 text-amber-300 cursor-pointer"
            >
              Column Stats: {columns[ctxMenu.colIdx]?.name}
            </button>
          )}

          {(() => {
            const colName = columns[ctxMenu.colIdx]?.name ?? "";
            const fk = fkByCol[colName];
            const cell = rows[ctxMenu.rowIdx]?.[ctxMenu.colIdx];
            if (!fk || !cell || cell.type === "Null" || !onJumpForeignKey) return null;
            return (
              <button
                onClick={() => {
                  onJumpForeignKey(fk.to_table, fk.to_column, cell);
                  setCtxMenu(null);
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-sky-500/20 text-sky-300 font-medium cursor-pointer"
              >
                Jump to {fk.to_table}.{fk.to_column} ↗
              </button>
            );
          })()}

          <div className="my-1 border-t border-zinc-800" />
          <div className="px-3 py-1 text-[10px] uppercase tracking-wider text-zinc-500">
            Highlight Row
          </div>
          <div className="px-3 py-1 flex items-center gap-1.5">
            {(["amber", "emerald", "sky", "red"] as const).map((color) => (
              <button
                key={color}
                onClick={() => {
                  setRowHighlights((prev) => ({ ...prev, [ctxMenu.rowIdx]: color }));
                  setCtxMenu(null);
                }}
                className={`w-5 h-5 rounded-full border border-zinc-700 cursor-pointer ${
                  color === "amber"
                    ? "bg-amber-400"
                    : color === "emerald"
                    ? "bg-emerald-400"
                    : color === "sky"
                    ? "bg-sky-400"
                    : "bg-red-400"
                }`}
                title={`Highlight ${color}`}
              />
            ))}
            <button
              onClick={() => {
                setRowHighlights((prev) => {
                  const next = { ...prev };
                  delete next[ctxMenu.rowIdx];
                  return next;
                });
                setCtxMenu(null);
              }}
              className="ml-auto text-[11px] text-zinc-400 hover:text-zinc-200 cursor-pointer"
            >
              Clear
            </button>
          </div>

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

      {/* Header Right-Click Context Menu */}
      {headerMenu && columns[headerMenu.colIdx] && (
        <div
          style={{ left: headerMenu.x, top: headerMenu.y }}
          className="fixed z-50 w-52 rounded-md border border-zinc-800 bg-zinc-900 shadow-2xl py-1 text-xs font-sans"
          onClick={(e) => e.stopPropagation()}
        >
          {onProfileColumn && (
            <button
              onClick={() => {
                onProfileColumn(headerMenu.colIdx);
                setHeaderMenu(null);
              }}
              className="w-full text-left px-3 py-1.5 hover:bg-zinc-800 text-amber-300 cursor-pointer"
            >
              Column Stats: {columns[headerMenu.colIdx].name}
            </button>
          )}
          <button
            onClick={() => {
              const idx = headerMenu.colIdx;
              setPinnedCols((prev) =>
                prev.includes(idx) ? prev.filter((c) => c !== idx) : [...prev, idx]
              );
              setHeaderMenu(null);
            }}
            className="w-full text-left px-3 py-1.5 hover:bg-zinc-800 text-sky-300 cursor-pointer"
          >
            {pinnedCols.includes(headerMenu.colIdx) ? "Unpin Column" : "Pin Column to Left 📌"}
          </button>
          <button
            onClick={() => {
              const idx = headerMenu.colIdx;
              setHiddenCols((prev) => (prev.includes(idx) ? prev : [...prev, idx]));
              setPinnedCols((prev) => prev.filter((c) => c !== idx));
              setHeaderMenu(null);
            }}
            className="w-full text-left px-3 py-1.5 hover:bg-zinc-800 text-zinc-200 cursor-pointer"
          >
            Hide Column
          </button>
          {hiddenCols.length > 0 && (
            <button
              onClick={() => {
                setHiddenCols([]);
                setHeaderMenu(null);
              }}
              className="w-full text-left px-3 py-1.5 hover:bg-zinc-800 text-emerald-300 cursor-pointer"
            >
              Show All Hidden ({hiddenCols.length})
            </button>
          )}
          {onSortColumn && (
            <>
              <div className="my-1 border-t border-zinc-800" />
              <button
                onClick={() => {
                  onSortColumn(columns[headerMenu.colIdx].name);
                  setHeaderMenu(null);
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-zinc-800 text-zinc-200 cursor-pointer"
              >
                Toggle Sort ({columns[headerMenu.colIdx].name})
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
