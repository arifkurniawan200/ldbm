import { useMemo, useRef, useState } from "react";
import { Download } from "lucide-react";
import type { CellValue, ColumnMeta } from "../types/db";
import { formatCellText } from "./ResultGrid";

interface ResultChartProps {
  columns: ColumnMeta[];
  rows: CellValue[][];
}

type ChartMode = "bar" | "line" | "donut" | "scatter";
type AggFn = "count" | "sum" | "avg" | "min" | "max";
type SortMode = "val_desc" | "val_asc" | "label_asc";

function parseNumeric(cell: CellValue | undefined): number | null {
  if (!cell || cell.type === "Null") return null;
  if (cell.type === "Int" || cell.type === "Float") return Number(cell.value);
  if (cell.type === "Text") {
    const s = cell.value.trim();
    if (/^-?\d+(\.\d+)?$/.test(s)) {
      const n = Number(s);
      return Number.isFinite(n) ? n : null;
    }
  }
  return null;
}

function formatCompact(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (abs >= 10_000) return `${(n / 1_000).toFixed(1)}K`;
  return Number.isInteger(n) ? n.toLocaleString() : n.toLocaleString(undefined, { maximumFractionDigits: 2 });
}

const PALETTE = [
  "#38bdf8",
  "#34d399",
  "#fbbf24",
  "#f87171",
  "#a78bfa",
  "#fb7185",
  "#2dd4bf",
  "#f97316",
];

export function ResultChart({ columns, rows }: ResultChartProps) {
  const numericCols = useMemo(
    () =>
      columns
        .map((c, idx) => ({ name: c.name, idx }))
        .filter(({ idx }) => rows.slice(0, 100).some((r) => parseNumeric(r[idx]) !== null)),
    [columns, rows]
  );

  const defaultCatIdx = useMemo(() => {
    const nonNum = columns.findIndex((_, i) => !numericCols.some((n) => n.idx === i));
    return nonNum >= 0 ? nonNum : 0;
  }, [columns, numericCols]);

  const [chartType, setChartType] = useState<ChartMode>("bar");
  const [xIdx, setXIdx] = useState<number>(defaultCatIdx);
  const [yIdx, setYIdx] = useState<number>(() => numericCols[0]?.idx ?? 0);
  const [aggFn, setAggFn] = useState<AggFn>(() => (numericCols.length > 0 ? "sum" : "count"));
  const [topN, setTopN] = useState<number>(15);
  const [sortMode, setSortMode] = useState<SortMode>("val_desc");
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  const safeXIdx = xIdx < columns.length ? xIdx : 0;
  const safeYIdx = yIdx < columns.length ? yIdx : (numericCols[0]?.idx ?? 0);

  const aggregated = useMemo(() => {
    if (columns.length === 0 || rows.length === 0) return [];
    if (chartType === "scatter") return [];

    const groups = new Map<string, { label: string; count: number; sum: number; min: number; max: number }>();

    for (const r of rows) {
      const xCell = r[safeXIdx];
      const label = !xCell || xCell.type === "Null" ? "(NULL)" : formatCellText(xCell);
      const yNum = parseNumeric(r[safeYIdx]);

      let entry = groups.get(label);
      if (!entry) {
        entry = { label, count: 0, sum: 0, min: Infinity, max: -Infinity };
        groups.set(label, entry);
      }
      entry.count += 1;
      if (yNum !== null) {
        entry.sum += yNum;
        if (yNum < entry.min) entry.min = yNum;
        if (yNum > entry.max) entry.max = yNum;
      }
    }

    const list = Array.from(groups.values()).map((g) => {
      let value = g.count;
      if (aggFn === "sum") value = g.sum;
      else if (aggFn === "avg") value = g.count > 0 ? g.sum / g.count : 0;
      else if (aggFn === "min") value = g.min === Infinity ? 0 : g.min;
      else if (aggFn === "max") value = g.max === -Infinity ? 0 : g.max;
      return { label: g.label, value, count: g.count };
    });

    if (sortMode === "val_desc") list.sort((a, b) => b.value - a.value);
    else if (sortMode === "val_asc") list.sort((a, b) => a.value - b.value);
    else list.sort((a, b) => a.label.localeCompare(b.label));

    return topN > 0 ? list.slice(0, topN) : list;
  }, [columns.length, rows, chartType, safeXIdx, safeYIdx, aggFn, sortMode, topN]);

  const scatterPoints = useMemo(() => {
    if (chartType !== "scatter") return [];
    const pts: Array<{ x: number; y: number; label: string }> = [];
    for (let i = 0; i < Math.min(rows.length, 400); i++) {
      const r = rows[i];
      const xv = parseNumeric(r[safeXIdx]);
      const yv = parseNumeric(r[safeYIdx]);
      if (xv !== null && yv !== null) {
        pts.push({ x: xv, y: yv, label: `Row #${i + 1}` });
      }
    }
    return pts;
  }, [chartType, rows, safeXIdx, safeYIdx]);

  if (columns.length === 0 || rows.length === 0) {
    return (
      <div className="h-full flex items-center justify-center text-xs text-zinc-500">
        Jalankan query yang memiliki data untuk divisualisasikan sebagai chart.
      </div>
    );
  }

  const values = aggregated.map((d) => d.value);
  const totalVal = values.reduce((a, b) => a + b, 0);
  const maxVal = Math.max(...values.map((v) => Math.abs(v)), 1);
  const minVal = values.length > 0 ? Math.min(...values) : 0;
  const avgVal = values.length > 0 ? totalVal / values.length : 0;
  const positiveSum = values.reduce((a, b) => a + Math.max(0, b), 0) || 1;

  const handleExportSvg = () => {
    if (!svgRef.current) return;
    const serializer = new XMLSerializer();
    const svgStr = serializer.serializeToString(svgRef.current);
    const blob = new Blob([svgStr], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ldbm_chart_${chartType}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="h-full flex flex-col p-3 gap-2.5 text-xs overflow-auto">
      {/* Controls */}
      <div className="flex flex-wrap items-center gap-2 pb-2 border-b border-zinc-800 shrink-0">
        <div className="flex items-center gap-1">
          {(["bar", "line", "donut", "scatter"] as const).map((t) => (
            <button
              key={t}
              onClick={() => {
                setChartType(t);
                setHoverIdx(null);
              }}
              className={`px-2 py-1 rounded capitalize cursor-pointer ${
                chartType === t
                  ? "bg-sky-500 text-zinc-950 font-semibold"
                  : "bg-zinc-900 border border-zinc-800 text-zinc-300 hover:bg-zinc-800"
              }`}
            >
              {t}
            </button>
          ))}
        </div>

        <label className="flex items-center gap-1 text-zinc-400">
          {chartType === "scatter" ? "X:" : "Group:"}
          <select
            value={safeXIdx}
            onChange={(e) => setXIdx(Number(e.target.value))}
            className="px-1.5 py-1 rounded bg-zinc-950 border border-zinc-800 text-zinc-200 max-w-[140px]"
          >
            {columns.map((c, i) => (
              <option key={c.name} value={i}>
                {c.name}
              </option>
            ))}
          </select>
        </label>

        {chartType !== "scatter" && (
          <label className="flex items-center gap-1 text-zinc-400">
            Agg:
            <select
              value={aggFn}
              onChange={(e) => setAggFn(e.target.value as AggFn)}
              className="px-1.5 py-1 rounded bg-zinc-950 border border-zinc-800 text-zinc-200 uppercase"
            >
              <option value="count">COUNT</option>
              <option value="sum">SUM</option>
              <option value="avg">AVG</option>
              <option value="min">MIN</option>
              <option value="max">MAX</option>
            </select>
          </label>
        )}

        {(aggFn !== "count" || chartType === "scatter") && (
          <label className="flex items-center gap-1 text-zinc-400">
            {chartType === "scatter" ? "Y:" : "Col:"}
            <select
              value={safeYIdx}
              onChange={(e) => setYIdx(Number(e.target.value))}
              className="px-1.5 py-1 rounded bg-zinc-950 border border-zinc-800 text-zinc-200 max-w-[150px]"
            >
              {(numericCols.length > 0 ? numericCols : columns.map((c, idx) => ({ name: c.name, idx }))).map(
                (c) => (
                  <option key={c.name} value={c.idx}>
                    {c.name}
                  </option>
                )
              )}
            </select>
          </label>
        )}

        {chartType !== "scatter" && (
          <>
            <select
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as SortMode)}
              className="px-1.5 py-1 rounded bg-zinc-950 border border-zinc-800 text-zinc-300"
            >
              <option value="val_desc">Value Desc</option>
              <option value="val_asc">Value Asc</option>
              <option value="label_asc">Label A-Z</option>
            </select>
            <select
              value={topN}
              onChange={(e) => setTopN(Number(e.target.value))}
              className="px-1.5 py-1 rounded bg-zinc-950 border border-zinc-800 text-zinc-300"
            >
              <option value={10}>Top 10</option>
              <option value={15}>Top 15</option>
              <option value={30}>Top 30</option>
              <option value={0}>All</option>
            </select>
          </>
        )}

        <button
          onClick={handleExportSvg}
          className="ml-auto px-2 py-1 rounded border border-zinc-800 hover:bg-zinc-800 text-zinc-300 flex items-center gap-1 cursor-pointer"
          title="Export Chart as SVG"
        >
          <Download className="w-3 h-3" /> SVG
        </button>
      </div>

      {/* KPI Strip */}
      {chartType !== "scatter" && (
        <div className="grid grid-cols-5 gap-2 shrink-0">
          <div className="px-2.5 py-1.5 rounded bg-zinc-900/80 border border-zinc-800">
            <div className="text-[10px] text-zinc-500 uppercase">Groups</div>
            <div className="font-mono-code font-semibold text-zinc-100">{aggregated.length}</div>
          </div>
          <div className="px-2.5 py-1.5 rounded bg-zinc-900/80 border border-zinc-800">
            <div className="text-[10px] text-zinc-500 uppercase">Total</div>
            <div className="font-mono-code font-semibold text-sky-400">{formatCompact(totalVal)}</div>
          </div>
          <div className="px-2.5 py-1.5 rounded bg-zinc-900/80 border border-zinc-800">
            <div className="text-[10px] text-zinc-500 uppercase">Avg</div>
            <div className="font-mono-code font-semibold text-emerald-400">{formatCompact(avgVal)}</div>
          </div>
          <div className="px-2.5 py-1.5 rounded bg-zinc-900/80 border border-zinc-800">
            <div className="text-[10px] text-zinc-500 uppercase">Min</div>
            <div className="font-mono-code font-semibold text-zinc-200">{formatCompact(minVal)}</div>
          </div>
          <div className="px-2.5 py-1.5 rounded bg-zinc-900/80 border border-zinc-800">
            <div className="text-[10px] text-zinc-500 uppercase">Max</div>
            <div className="font-mono-code font-semibold text-amber-300">{formatCompact(Math.max(...values, 0))}</div>
          </div>
        </div>
      )}

      {/* Hover Tooltip Bar */}
      {hoverIdx !== null && chartType !== "scatter" && aggregated[hoverIdx] && (
        <div className="px-2.5 py-1 rounded bg-sky-500/10 border border-sky-500/30 text-sky-200 font-mono-code text-[11px] flex items-center justify-between shrink-0">
          <span>
            <b>{aggregated[hoverIdx].label}</b> • {aggregated[hoverIdx].count.toLocaleString()} row(s)
          </span>
          <span>
            {aggFn.toUpperCase()}: <b>{aggregated[hoverIdx].value.toLocaleString(undefined, { maximumFractionDigits: 2 })}</b> (
            {((Math.max(0, aggregated[hoverIdx].value) / positiveSum) * 100).toFixed(1)}%)
          </span>
        </div>
      )}

      {/* Visualization Canvas */}
      <div className="flex-1 min-h-[200px] rounded border border-zinc-800 bg-zinc-950/60 p-3 flex items-center justify-center overflow-auto">
        {chartType === "bar" && (
          <svg
            ref={svgRef}
            viewBox={`0 0 720 ${Math.max(220, aggregated.length * 28 + 20)}`}
            className="w-full h-full max-h-full"
          >
            {aggregated.map((d, i) => {
              const barW = Math.max(4, (Math.abs(d.value) / maxVal) * 430);
              const y = 12 + i * 28;
              const isHover = hoverIdx === i;
              return (
                <g
                  key={d.label + i}
                  onMouseEnter={() => setHoverIdx(i)}
                  onMouseLeave={() => setHoverIdx(null)}
                  className="cursor-pointer"
                >
                  <text
                    x={160}
                    y={y + 14}
                    textAnchor="end"
                    fill="#a1a1aa"
                    fontSize="11"
                    fontFamily="monospace"
                  >
                    {d.label.length > 22 ? `${d.label.slice(0, 21)}…` : d.label}
                  </text>
                  <rect
                    x={170}
                    y={y + 2}
                    width={barW}
                    height={18}
                    rx={3}
                    fill={PALETTE[i % PALETTE.length]}
                    opacity={isHover ? 1 : 0.85}
                  />
                  <text
                    x={176 + barW}
                    y={y + 15}
                    fill="#e4e4e7"
                    fontSize="11"
                    fontFamily="monospace"
                  >
                    {formatCompact(d.value)} ({d.count})
                  </text>
                </g>
              );
            })}
          </svg>
        )}

        {chartType === "line" && (
          <svg ref={svgRef} viewBox="0 0 720 260" className="w-full h-full">
            {[0, 0.25, 0.5, 0.75, 1].map((t) => {
              const y = 215 - t * 185;
              return (
                <g key={t}>
                  <line x1={65} y1={y} x2={695} y2={y} stroke="#27272a" strokeDasharray="3,3" />
                  <text x={58} y={y + 4} textAnchor="end" fill="#71717a" fontSize="10" fontFamily="monospace">
                    {formatCompact(maxVal * t)}
                  </text>
                </g>
              );
            })}
            {aggregated.length > 1 && (
              <polygon
                fill="rgba(56, 189, 248, 0.14)"
                points={`65,215 ${aggregated
                  .map((d, i) => {
                    const x = 65 + (i / Math.max(1, aggregated.length - 1)) * 620;
                    const y = 215 - (Math.max(0, d.value) / maxVal) * 185;
                    return `${x},${y}`;
                  })
                  .join(" ")} 685,215`}
              />
            )}
            <polyline
              fill="none"
              stroke="#38bdf8"
              strokeWidth="2.5"
              points={aggregated
                .map((d, i) => {
                  const x = 65 + (i / Math.max(1, aggregated.length - 1)) * 620;
                  const y = 215 - (Math.max(0, d.value) / maxVal) * 185;
                  return `${x},${y}`;
                })
                .join(" ")}
            />
            {aggregated.map((d, i) => {
              const x = 65 + (i / Math.max(1, aggregated.length - 1)) * 620;
              const y = 215 - (Math.max(0, d.value) / maxVal) * 185;
              return (
                <g
                  key={d.label + i}
                  onMouseEnter={() => setHoverIdx(i)}
                  onMouseLeave={() => setHoverIdx(null)}
                  className="cursor-pointer"
                >
                  <circle cx={x} cy={y} r={hoverIdx === i ? 6 : 4} fill="#38bdf8" stroke="#09090b" strokeWidth="1.5" />
                  <text x={x} y={235} textAnchor="middle" fill="#a1a1aa" fontSize="9">
                    {d.label.slice(0, 8)}
                  </text>
                </g>
              );
            })}
          </svg>
        )}

        {chartType === "donut" && (
          <div className="flex flex-wrap items-center justify-center gap-6 w-full">
            <svg ref={svgRef} viewBox="0 0 220 220" className="w-52 h-52 shrink-0">
              {(() => {
                let accAngle = -Math.PI / 2;
                return aggregated.map((d, i) => {
                  const slice = (Math.max(0, d.value) / positiveSum) * Math.PI * 2;
                  const x1 = 110 + 88 * Math.cos(accAngle);
                  const y1 = 110 + 88 * Math.sin(accAngle);
                  accAngle += slice;
                  const x2 = 110 + 88 * Math.cos(accAngle);
                  const y2 = 110 + 88 * Math.sin(accAngle);
                  const large = slice > Math.PI ? 1 : 0;
                  const path =
                    slice >= Math.PI * 1.999
                      ? `M 110 22 A 88 88 0 1 1 109.9 22 Z`
                      : `M 110 110 L ${x1} ${y1} A 88 88 0 ${large} 1 ${x2} ${y2} Z`;
                  return (
                    <path
                      key={d.label + i}
                      d={path}
                      fill={PALETTE[i % PALETTE.length]}
                      stroke="#09090b"
                      strokeWidth="1.5"
                      opacity={hoverIdx === null || hoverIdx === i ? 1 : 0.45}
                      onMouseEnter={() => setHoverIdx(i)}
                      onMouseLeave={() => setHoverIdx(null)}
                      className="cursor-pointer"
                    />
                  );
                });
              })()}
              <circle cx="110" cy="110" r="48" fill="#09090b" />
              <text x="110" y="106" textAnchor="middle" fill="#a1a1aa" fontSize="10">
                {aggFn.toUpperCase()}
              </text>
              <text x="110" y="124" textAnchor="middle" fill="#f4f4f5" fontSize="13" fontWeight="bold" fontFamily="monospace">
                {formatCompact(totalVal)}
              </text>
            </svg>
            <div className="space-y-1 text-xs max-h-52 overflow-y-auto min-w-[200px]">
              {aggregated.map((d, i) => (
                <div
                  key={d.label + i}
                  onMouseEnter={() => setHoverIdx(i)}
                  onMouseLeave={() => setHoverIdx(null)}
                  className="flex items-center justify-between gap-3 px-1.5 py-0.5 rounded hover:bg-zinc-900 cursor-pointer"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-sm shrink-0"
                      style={{ backgroundColor: PALETTE[i % PALETTE.length] }}
                    />
                    <span className="truncate max-w-[140px] text-zinc-300">{d.label}</span>
                  </div>
                  <span className="text-zinc-400 font-mono-code shrink-0">
                    {formatCompact(d.value)} ({((Math.max(0, d.value) / positiveSum) * 100).toFixed(1)}%)
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {chartType === "scatter" && (
          scatterPoints.length === 0 ? (
            <div className="text-xs text-zinc-500">
              Pilih dua kolom numerik untuk menampilkan Scatter Plot.
            </div>
          ) : (
            <svg ref={svgRef} viewBox="0 0 720 260" className="w-full h-full">
              {(() => {
                const xs = scatterPoints.map((p) => p.x);
                const ys = scatterPoints.map((p) => p.y);
                const minX = Math.min(...xs);
                const maxX = Math.max(...xs);
                const minY = Math.min(...ys);
                const maxY = Math.max(...ys);
                const spanX = maxX - minX || 1;
                const spanY = maxY - minY || 1;
                return (
                  <>
                    <line x1={65} y1={220} x2={690} y2={220} stroke="#3f3f46" />
                    <line x1={65} y1={20} x2={65} y2={220} stroke="#3f3f46" />
                    <text x={65} y={240} fill="#71717a" fontSize="10" fontFamily="monospace">
                      {formatCompact(minX)}
                    </text>
                    <text x={690} y={240} textAnchor="end" fill="#71717a" fontSize="10" fontFamily="monospace">
                      {formatCompact(maxX)}
                    </text>
                    <text x={58} y={220} textAnchor="end" fill="#71717a" fontSize="10" fontFamily="monospace">
                      {formatCompact(minY)}
                    </text>
                    <text x={58} y={28} textAnchor="end" fill="#71717a" fontSize="10" fontFamily="monospace">
                      {formatCompact(maxY)}
                    </text>
                    {scatterPoints.map((p, idx) => {
                      const cx = 65 + ((p.x - minX) / spanX) * 620;
                      const cy = 220 - ((p.y - minY) / spanY) * 195;
                      return (
                        <circle
                          key={idx}
                          cx={cx}
                          cy={cy}
                          r={3.5}
                          fill="#38bdf8"
                          opacity={0.75}
                        >
                          <title>{`${p.label}: (${p.x}, ${p.y})`}</title>
                        </circle>
                      );
                    })}
                  </>
                );
              })()}
            </svg>
          )
        )}
      </div>
    </div>
  );
}
