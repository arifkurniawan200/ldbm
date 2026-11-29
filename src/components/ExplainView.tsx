import { useState } from "react";
import { AlertTriangle, CheckCircle2, Code2, Copy } from "lucide-react";
import type { ExplainNode, ExplainReport } from "../types/db";

interface ExplainViewProps {
  report: ExplainReport | null;
  loading: boolean;
  onOpenIndexSql?: (sql: string) => void;
}

function buildIndexSql(suggestion: string): string | null {
  const tblMatch = suggestion.match(/on\s+'([^']+)'/i);
  if (!tblMatch) return null;
  const table = tblMatch[1];
  const filterMatch = suggestion.match(/Filter:\s*\(?([a-zA-Z_][a-zA-Z0-9_]*)/i);
  const col = filterMatch ? filterMatch[1] : "<column_name>";
  const idxName = `idx_${table}_${col === "<column_name>" ? "col" : col}`;
  return `CREATE INDEX ${idxName} ON ${table} (${col});`;
}

function PlanNodeItem({ node, depth = 0, maxTime }: { node: ExplainNode; depth?: number; maxTime: number }) {
  const pct =
    node.actual_time_ms !== null && maxTime > 0
      ? Math.min(100, Math.round((node.actual_time_ms / maxTime) * 100))
      : null;

  return (
    <div className="space-y-1">
      <div
        style={{ marginLeft: `${depth * 18}px` }}
        className={`p-2 rounded border text-xs ${
          node.is_seq_scan
            ? "bg-amber-500/10 border-amber-500/40"
            : "bg-zinc-900/70 border-zinc-800"
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-mono-code">
            <span className={`font-semibold ${node.is_seq_scan ? "text-amber-400" : "text-sky-400"}`}>
              {node.node_type}
            </span>
            {node.relation && (
              <span className="px-1.5 py-0.5 rounded bg-zinc-950 border border-zinc-800 text-zinc-200">
                {node.relation}
              </span>
            )}
            {node.is_seq_scan && (
              <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[10px] font-semibold">
                SEQ SCAN
              </span>
            )}
          </div>
          <div className="flex items-center gap-3 font-mono-code text-[11px] text-zinc-400 tabular-nums">
            {node.rows !== null && <span>{node.rows} rows</span>}
            {node.cost !== null && <span>cost {node.cost.toFixed(1)}</span>}
            {node.actual_time_ms !== null && (
              <span className="text-zinc-200 font-semibold">{node.actual_time_ms.toFixed(2)} ms</span>
            )}
          </div>
        </div>
        {node.detail && (
          <div className="mt-1 font-mono-code text-[11px] text-zinc-400 truncate" title={node.detail}>
            {node.detail}
          </div>
        )}
        {pct !== null && (
          <div className="mt-1.5 h-1 w-full rounded bg-zinc-800 overflow-hidden">
            <div
              className={`h-full ${node.is_seq_scan ? "bg-amber-500" : "bg-sky-500"}`}
              style={{ width: `${pct}%` }}
            />
          </div>
        )}
      </div>
      {node.children.map((child) => (
        <PlanNodeItem key={child.id} node={child} depth={depth + 1} maxTime={maxTime} />
      ))}
    </div>
  );
}

export function ExplainView({ report, loading, onOpenIndexSql }: ExplainViewProps) {
  const [showRaw, setShowRaw] = useState(false);

  if (loading) {
    return (
      <div className="h-full flex items-center justify-center text-xs text-zinc-500">
        Analyzing query execution plan...
      </div>
    );
  }

  if (!report) {
    return (
      <div className="h-full flex items-center justify-center text-xs text-zinc-500">
        Click <b>Explain</b> (Ctrl+Shift+E) to analyze execution plan & index usage.
      </div>
    );
  }

  const maxTime = report.nodes[0]?.actual_time_ms ?? 1;

  return (
    <div className="h-full overflow-y-auto p-3 space-y-3 text-xs">
      {/* Index Advisor */}
      {report.suggestions.length > 0 ? (
        <div className="p-2.5 rounded border border-amber-500/30 bg-amber-500/10 space-y-2">
          <div className="font-semibold text-amber-300 flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5" />
            Index Advisor ({report.suggestions.length} suggestion)
          </div>
          <ul className="space-y-1.5 text-amber-200/90 font-mono-code text-[11px]">
            {report.suggestions.map((s, i) => {
              const idxSql = buildIndexSql(s);
              return (
                <li key={i} className="space-y-1">
                  <div>• {s}</div>
                  {idxSql && (
                    <div className="flex flex-wrap items-center gap-2 pl-3">
                      <code className="px-1.5 py-0.5 rounded bg-zinc-950/80 border border-amber-500/30 text-amber-200">
                        {idxSql}
                      </code>
                      <button
                        onClick={() => navigator.clipboard.writeText(idxSql)}
                        className="px-1.5 py-0.5 rounded border border-zinc-700 hover:bg-zinc-800 text-zinc-200 font-sans text-[10px] flex items-center gap-1 cursor-pointer"
                      >
                        <Copy className="w-2.5 h-2.5" /> Copy
                      </button>
                      {onOpenIndexSql && (
                        <button
                          onClick={() => onOpenIndexSql(idxSql)}
                          className="px-1.5 py-0.5 rounded bg-amber-500 hover:bg-amber-400 text-zinc-950 font-sans font-semibold text-[10px] cursor-pointer"
                        >
                          Open in Tab
                        </button>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ) : (
        <div className="p-2 rounded border border-emerald-500/30 bg-emerald-500/10 text-emerald-300 flex items-center gap-1.5">
          <CheckCircle2 className="w-3.5 h-3.5" />
          No full table scans detected in this execution plan.
        </div>
      )}

      <div className="flex items-center justify-between">
        <span className="font-semibold text-zinc-400 uppercase tracking-wider text-[11px]">
          Execution Plan ({report.dialect})
        </span>
        <button
          onClick={() => setShowRaw((v) => !v)}
          className="px-2 py-0.5 rounded border border-zinc-800 hover:bg-zinc-800 text-zinc-400 flex items-center gap-1 cursor-pointer"
        >
          <Code2 className="w-3 h-3" /> {showRaw ? "Tree View" : "Raw Output"}
        </button>
      </div>

      {showRaw ? (
        <pre className="p-3 rounded bg-zinc-950 border border-zinc-800 font-mono-code text-[11px] overflow-auto whitespace-pre-wrap text-zinc-300">
          {report.raw_output}
        </pre>
      ) : (
        <div className="space-y-1.5">
          {report.nodes.map((n) => (
            <PlanNodeItem key={n.id} node={n} maxTime={maxTime} />
          ))}
        </div>
      )}
    </div>
  );
}
