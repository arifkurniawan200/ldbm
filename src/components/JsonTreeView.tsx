import { useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Copy, Search } from "lucide-react";

interface JsonTreeViewProps {
  jsonString: string | null;
}

function tryParseNestedJson(val: unknown): unknown {
  if (typeof val === "string") {
    const trimmed = val.trim();
    if (
      (trimmed.startsWith("{") && trimmed.endsWith("}")) ||
      (trimmed.startsWith("[") && trimmed.endsWith("]"))
    ) {
      try {
        return JSON.parse(trimmed);
      } catch {
        return val;
      }
    }
  }
  return val;
}

function JsonNode({
  name,
  value,
  depth = 0,
  search,
  defaultExpanded,
  path,
}: {
  name?: string;
  value: unknown;
  depth?: number;
  search: string;
  defaultExpanded: boolean;
  path: string;
}) {
  const parsed = tryParseNestedJson(value);
  const isObj = parsed !== null && typeof parsed === "object";
  const [expanded, setExpanded] = useState(defaultExpanded || depth < 2);

  if (search) {
    const haystack = `${name ?? ""} ${isObj ? JSON.stringify(parsed) : String(parsed)}`.toLowerCase();
    if (!haystack.includes(search.toLowerCase())) {
      return null;
    }
  }

  if (!isObj) {
    const valStr = parsed === null ? "null" : typeof parsed === "string" ? `"${parsed}"` : String(parsed);
    const valColor =
      parsed === null
        ? "text-zinc-500 italic"
        : typeof parsed === "number"
        ? "text-amber-300"
        : typeof parsed === "boolean"
        ? "text-sky-400"
        : "text-emerald-300";

    return (
      <div
        style={{ paddingLeft: `${depth * 14}px` }}
        className="group flex items-start gap-1.5 py-0.5 hover:bg-zinc-800/40 rounded px-1 font-mono-code text-[11px]"
      >
        {name !== undefined && <span className="text-sky-300 shrink-0">{name}:</span>}
        <span className={`${valColor} break-all flex-1`}>{valStr}</span>
        <button
          onClick={() => navigator.clipboard.writeText(parsed === null ? "null" : String(parsed))}
          className="opacity-0 group-hover:opacity-100 text-zinc-500 hover:text-zinc-200 shrink-0 cursor-pointer"
          title={`Copy value (${path})`}
        >
          <Copy className="w-3 h-3" />
        </button>
      </div>
    );
  }

  const isArray = Array.isArray(parsed);
  const entries = isArray
    ? (parsed as unknown[]).map((v, i) => [String(i), v] as const)
    : Object.entries(parsed as Record<string, unknown>);

  return (
    <div>
      <div
        style={{ paddingLeft: `${depth * 14}px` }}
        onClick={() => setExpanded((e) => !e)}
        className="group flex items-center gap-1 py-0.5 hover:bg-zinc-800/40 rounded px-1 cursor-pointer font-mono-code text-[11px]"
      >
        {expanded ? (
          <ChevronDown className="w-3 h-3 text-zinc-500 shrink-0" />
        ) : (
          <ChevronRight className="w-3 h-3 text-zinc-500 shrink-0" />
        )}
        {name !== undefined && <span className="text-sky-300">{name}:</span>}
        <span className="text-zinc-500">
          {isArray ? `Array(${entries.length})` : `{${entries.length}}`}
        </span>
        <button
          onClick={(e) => {
            e.stopPropagation();
            navigator.clipboard.writeText(JSON.stringify(parsed, null, 2));
          }}
          className="ml-auto opacity-0 group-hover:opacity-100 text-zinc-500 hover:text-zinc-200 cursor-pointer"
          title={`Copy JSON (${path})`}
        >
          <Copy className="w-3 h-3" />
        </button>
      </div>
      {expanded &&
        entries.map(([k, v]) => (
          <JsonNode
            key={k}
            name={k}
            value={v}
            depth={depth + 1}
            search={search}
            defaultExpanded={defaultExpanded}
            path={path ? `${path}.${k}` : k}
          />
        ))}
    </div>
  );
}

export function JsonTreeView({ jsonString }: JsonTreeViewProps) {
  const [search, setSearch] = useState("");
  const [rawMode, setRawMode] = useState(false);

  const parsed = useMemo(() => {
    if (!jsonString) return null;
    try {
      return JSON.parse(jsonString);
    } catch {
      return null;
    }
  }, [jsonString]);

  if (!jsonString) {
    return (
      <div className="flex-1 p-3 text-xs text-zinc-500">
        Select a row in the grid to inspect its values.
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col min-h-0">
      <div className="p-2 border-b border-zinc-800 flex items-center gap-1.5 shrink-0">
        <div className="relative flex-1">
          <Search className="w-3 h-3 text-zinc-500 absolute left-2 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter keys / values..."
            className="w-full pl-6 pr-2 py-1 rounded bg-zinc-950 border border-zinc-800 text-[11px] text-zinc-200 focus:outline-none focus:border-sky-500"
          />
        </div>
        <button
          onClick={() => setRawMode((v) => !v)}
          className="px-2 py-1 rounded border border-zinc-800 hover:bg-zinc-800 text-[11px] text-zinc-300 cursor-pointer"
        >
          {rawMode ? "Tree" : "Raw"}
        </button>
      </div>

      {rawMode || parsed === null ? (
        <pre className="flex-1 p-3 text-xs font-mono-code overflow-auto text-zinc-300 whitespace-pre-wrap select-text">
          {jsonString}
        </pre>
      ) : (
        <div className="flex-1 overflow-auto p-2">
          <JsonNode
            value={parsed}
            search={search}
            defaultExpanded={Boolean(search)}
            path="root"
          />
        </div>
      )}
    </div>
  );
}
