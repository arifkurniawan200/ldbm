import { useMemo, useState } from "react";
import type { CellValue, ColumnMeta } from "../types/db";
import { formatCellText } from "./ResultGrid";

interface ResultChartProps {
  columns: ColumnMeta[];
  rows: CellValue[][];
}

export function ResultChart({ columns, rows }: ResultChartProps) {
  const numericCols = useMemo(
    () =>
      columns
        .map((c, idx) => ({ name: c.name, idx }))
        .filter(({ idx }) =>
          rows.some((r) => r[idx]?.type === "Int" || r[idx]?.type === "Float")
        ),
    [columns, rows]
  );

  const [chartType, setChartType] = useState<"bar" | "line" | "pie">("bar");
  const [xIdx, setXIdx] = useState<number>(0);
  const [yIdx, setYIdx] = useState<number>(() => numericCols[0]?.idx ?? 0);

  if (columns.length === 0 || rows.length === 0) {
    return (
      <div className="h-full flex items-center justify-center text-xs text-zinc-500">
        Run a query with numeric data to visualize it as a chart.
      </div>
    );
  }

  const data = rows.slice(0, 40).map((r, i) => {
    const labelCell = r[xIdx];
    const valCell = r[yIdx];
    const label = labelCell ? formatCellText(labelCell) : `#${i + 1}`;
    const value =
      valCell && (valCell.type === "Int" || valCell.type === "Float")
        ? valCell.value
        : Number(valCell ? formatCellText(valCell) : 0) || 0;
    return { label, value };
  });

  const maxVal = Math.max(...data.map((d) => Math.abs(d.value)), 1);
  const totalVal = data.reduce((sum, d) => sum + Math.max(0, d.value), 0) || 1;
  const palette = ["#38bdf8", "#34d399", "#fbbf24", "#f87171", "#a78bfa", "#fb7185"];

  return (
    <div className="h-full flex flex-col p-3 gap-3 text-xs overflow-auto">
      <div className="flex flex-wrap items-center gap-3 pb-2 border-b border-zinc-800">
        <div className="flex items-center gap-1">
          {(["bar", "line", "pie"] as const).map((t) => (
            <button
              key={t}
              onClick={() => setChartType(t)}
              className={`px-2.5 py-1 rounded capitalize cursor-pointer ${
                chartType === t
                  ? "bg-sky-500 text-zinc-950 font-semibold"
                  : "bg-zinc-900 border border-zinc-800 text-zinc-300"
              }`}
            >
              {t}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-1.5 text-zinc-400">
          X / Label:
          <select
            value={xIdx}
            onChange={(e) => setXIdx(Number(e.target.value))}
            className="px-2 py-1 rounded bg-zinc-950 border border-zinc-800 text-zinc-200"
          >
            {columns.map((c, i) => (
              <option key={c.name} value={i}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1.5 text-zinc-400">
          Y / Value:
          <select
            value={yIdx}
            onChange={(e) => setYIdx(Number(e.target.value))}
            className="px-2 py-1 rounded bg-zinc-950 border border-zinc-800 text-zinc-200"
          >
            {columns.map((c, i) => (
              <option key={c.name} value={i}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <span className="text-zinc-500 ml-auto">Showing first {data.length} rows</span>
      </div>

      <div className="flex-1 min-h-[220px] flex items-center justify-center">
        {chartType === "bar" && (
          <svg viewBox="0 0 700 240" className="w-full h-full max-h-[280px]">
            {data.map((d, i) => {
              const barW = Math.max(8, Math.floor(640 / data.length) - 4);
              const x = 40 + i * (barW + 4);
              const h = Math.max(2, (Math.max(0, d.value) / maxVal) * 180);
              const y = 200 - h;
              return (
                <g key={i}>
                  <title>{`${d.label}: ${d.value}`}</title>
                  <rect x={x} y={y} width={barW} height={h} rx={2} fill="#38bdf8" opacity={0.85} />
                  {data.length <= 16 && (
                    <text
                      x={x + barW / 2}
                      y={218}
                      textAnchor="middle"
                      fill="#a1a1aa"
                      fontSize="10"
                    >
                      {d.label.slice(0, 10)}
                    </text>
                  )}
                </g>
              );
            })}
            <line x1="35" y1="200" x2="685" y2="200" stroke="#3f3f46" />
          </svg>
        )}

        {chartType === "line" && (
          <svg viewBox="0 0 700 240" className="w-full h-full max-h-[280px]">
            <polyline
              fill="none"
              stroke="#38bdf8"
              strokeWidth="2.5"
              points={data
                .map((d, i) => {
                  const x = 40 + (i / Math.max(1, data.length - 1)) * 630;
                  const y = 200 - (Math.max(0, d.value) / maxVal) * 180;
                  return `${x},${y}`;
                })
                .join(" ")}
            />
            {data.map((d, i) => {
              const x = 40 + (i / Math.max(1, data.length - 1)) * 630;
              const y = 200 - (Math.max(0, d.value) / maxVal) * 180;
              return (
                <circle key={i} cx={x} cy={y} r="3.5" fill="#38bdf8">
                  <title>{`${d.label}: ${d.value}`}</title>
                </circle>
              );
            })}
            <line x1="35" y1="200" x2="685" y2="200" stroke="#3f3f46" />
          </svg>
        )}

        {chartType === "pie" && (
          <div className="flex flex-wrap items-center justify-center gap-6">
            <svg viewBox="0 0 220 220" className="w-52 h-52">
              {(() => {
                let acc = 0;
                return data.slice(0, 10).map((d, i) => {
                  const frac = Math.max(0, d.value) / totalVal;
                  const startAngle = acc * 2 * Math.PI - Math.PI / 2;
                  acc += frac;
                  const endAngle = acc * 2 * Math.PI - Math.PI / 2;
                  const x1 = 110 + 90 * Math.cos(startAngle);
                  const y1 = 110 + 90 * Math.sin(startAngle);
                  const x2 = 110 + 90 * Math.cos(endAngle);
                  const y2 = 110 + 90 * Math.sin(endAngle);
                  const large = frac > 0.5 ? 1 : 0;
                  return (
                    <path
                      key={i}
                      d={`M 110 110 L ${x1} ${y1} A 90 90 0 ${large} 1 ${x2} ${y2} Z`}
                      fill={palette[i % palette.length]}
                      stroke="#09090b"
                      strokeWidth="1.5"
                    >
                      <title>{`${d.label}: ${d.value} (${Math.round(frac * 100)}%)`}</title>
                    </path>
                  );
                });
              })()}
            </svg>
            <div className="space-y-1 text-xs">
              {data.slice(0, 10).map((d, i) => (
                <div key={i} className="flex items-center gap-2">
                  <span
                    className="w-2.5 h-2.5 rounded-sm shrink-0"
                    style={{ backgroundColor: palette[i % palette.length] }}
                  />
                  <span className="truncate max-w-[140px] text-zinc-300">{d.label}</span>
                  <span className="font-mono-code text-zinc-400 tabular-nums">{d.value}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
