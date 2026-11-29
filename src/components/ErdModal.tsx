import { useEffect, useState } from "react";
import { Download, Network, X, ZoomIn, ZoomOut } from "lucide-react";
import { exportResultToFile, getSchemaRelations } from "../services/ipc";
import type { ForeignKeyRelation, TableMeta } from "../types/db";

interface ErdModalProps {
  connectionId: string;
  schema: string;
  tables: TableMeta[];
  onClose: () => void;
  onOpenTable: (tableName: string) => void;
}

export function ErdModal({
  connectionId,
  schema,
  tables,
  onClose,
  onOpenTable,
}: ErdModalProps) {
  const [relations, setRelations] = useState<ForeignKeyRelation[]>([]);
  const [zoom, setZoom] = useState(1);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    getSchemaRelations(connectionId, schema)
      .then(setRelations)
      .finally(() => setLoading(false));
  }, [connectionId, schema]);

  const cols = Math.max(2, Math.min(4, Math.ceil(Math.sqrt(tables.length))));
  const cardW = 200;
  const cardH = 84;
  const gapX = 70;
  const gapY = 60;

  const positions = new Map<string, { x: number; y: number }>();
  tables.forEach((t, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    positions.set(t.name, {
      x: 32 + col * (cardW + gapX),
      y: 32 + row * (cardH + gapY),
    });
  });

  const canvasW = Math.max(700, cols * (cardW + gapX) + 60);
  const canvasH = Math.max(460, Math.ceil(tables.length / cols) * (cardH + gapY) + 60);

  const handleExportSvg = async () => {
    const linesSvg = relations
      .map((rel) => {
        const from = positions.get(rel.from_table);
        const to = positions.get(rel.to_table);
        if (!from || !to) return "";
        const x1 = from.x + cardW / 2;
        const y1 = from.y + cardH / 2;
        const x2 = to.x + cardW / 2;
        const y2 = to.y + cardH / 2;
        return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#38bdf8" stroke-width="1.5"/><text x="${
          (x1 + x2) / 2
        }" y="${(y1 + y2) / 2 - 4}" fill="#94a3b8" font-size="10" text-anchor="middle">${rel.from_column} -&gt; ${rel.to_column}</text>`;
      })
      .join("");
    const boxesSvg = tables
      .map((t) => {
        const pos = positions.get(t.name) ?? { x: 20, y: 20 };
        return `<rect x="${pos.x}" y="${pos.y}" width="${cardW}" height="${cardH}" rx="6" fill="#18181b" stroke="#3f3f46"/><text x="${
          pos.x + 12
        }" y="${pos.y + 24}" fill="#f4f4f5" font-family="monospace" font-size="12" font-weight="bold">${t.name}</text><text x="${
          pos.x + 12
        }" y="${pos.y + 46}" fill="#71717a" font-family="sans-serif" font-size="10">${t.table_type}</text>`;
      })
      .join("");
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${canvasW}" height="${canvasH}" style="background:#09090b">${linesSvg}${boxesSvg}</svg>`;
    await exportResultToFile(`erd_${schema}.svg`, "svg", svg);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4" onClick={onClose}>
      <div
        className="w-full max-w-5xl h-[82vh] rounded-lg border border-zinc-800 bg-zinc-900 shadow-2xl flex flex-col overflow-hidden text-xs"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-2.5 border-b border-zinc-800 flex items-center justify-between">
          <div className="flex items-center gap-2 font-semibold text-sm">
            <Network className="w-4 h-4 text-sky-400" />
            Lightweight ERD — Schema: <span className="font-mono-code text-sky-400">{schema}</span>
            <span className="text-xs font-normal text-zinc-400">
              ({tables.length} tables, {relations.length} foreign keys)
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              onClick={handleExportSvg}
              className="px-2 py-1 rounded border border-zinc-800 hover:bg-zinc-800 text-zinc-300 flex items-center gap-1 cursor-pointer mr-2"
              title="Export ERD as SVG"
            >
              <Download className="w-3.5 h-3.5" /> Export SVG
            </button>
            <button
              onClick={() => setZoom((z) => Math.max(0.5, +(z - 0.15).toFixed(2)))}
              className="p-1 rounded border border-zinc-800 hover:bg-zinc-800 cursor-pointer"
              title="Zoom Out"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="font-mono-code w-11 text-center">{Math.round(zoom * 100)}%</span>
            <button
              onClick={() => setZoom((z) => Math.min(1.6, +(z + 0.15).toFixed(2)))}
              className="p-1 rounded border border-zinc-800 hover:bg-zinc-800 cursor-pointer"
              title="Zoom In"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button onClick={onClose} className="ml-2 text-zinc-400 hover:text-zinc-200 cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-auto bg-zinc-950 relative">
          {loading ? (
            <div className="h-full flex items-center justify-center text-zinc-500">
              Loading schema foreign key relations...
            </div>
          ) : (
            <div
              style={{
                width: `${canvasW}px`,
                height: `${canvasH}px`,
                transform: `scale(${zoom})`,
                transformOrigin: "top left",
              }}
              className="relative"
            >
              <svg width={canvasW} height={canvasH} className="absolute inset-0 pointer-events-none">
                <defs>
                  <marker id="arrow" markerWidth="8" markerHeight="8" refX="7" refY="3" orient="auto">
                    <path d="M0,0 L0,6 L7,3 z" fill="#38bdf8" />
                  </marker>
                </defs>
                {relations.map((rel, i) => {
                  const from = positions.get(rel.from_table);
                  const to = positions.get(rel.to_table);
                  if (!from || !to) return null;
                  const x1 = from.x + cardW / 2;
                  const y1 = from.y + cardH / 2;
                  const x2 = to.x + cardW / 2;
                  const y2 = to.y + cardH / 2;
                  return (
                    <g key={i}>
                      <line
                        x1={x1}
                        y1={y1}
                        x2={x2}
                        y2={y2}
                        stroke="#38bdf8"
                        strokeWidth="1.5"
                        strokeOpacity="0.65"
                        markerEnd="url(#arrow)"
                      />
                      <text
                        x={(x1 + x2) / 2}
                        y={(y1 + y2) / 2 - 4}
                        fill="#94a3b8"
                        fontSize="10"
                        textAnchor="middle"
                      >
                        {rel.from_column} → {rel.to_column}
                      </text>
                    </g>
                  );
                })}
              </svg>

              {tables.map((t) => {
                const pos = positions.get(t.name) ?? { x: 20, y: 20 };
                const fks = relations.filter((r) => r.from_table === t.name);
                return (
                  <div
                    key={t.name}
                    onClick={() => {
                      onOpenTable(t.name);
                      onClose();
                    }}
                    style={{ left: pos.x, top: pos.y, width: cardW, height: cardH }}
                    className="absolute rounded border border-zinc-700 bg-zinc-900/95 shadow-lg hover:border-sky-500 transition cursor-pointer overflow-hidden flex flex-col"
                  >
                    <div className="px-2.5 py-1.5 bg-zinc-800/90 border-b border-zinc-700 font-semibold font-mono-code text-zinc-100 truncate">
                      {t.name}
                    </div>
                    <div className="p-2 text-[11px] text-zinc-400 space-y-0.5 overflow-hidden">
                      <div className="text-zinc-500 uppercase text-[10px]">{t.table_type}</div>
                      {fks.length > 0 ? (
                        <div className="font-mono-code text-sky-400 truncate">
                          FK: {fks.map((f) => f.from_column).join(", ")}
                        </div>
                      ) : (
                        <div className="text-zinc-600">Click to open data</div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
