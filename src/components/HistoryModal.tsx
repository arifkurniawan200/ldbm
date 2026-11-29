import { useEffect, useState } from "react";
import { Clock, Search, Trash2, X } from "lucide-react";
import { clearQueryHistory, listQueryHistory } from "../services/ipc";
import type { HistoryEntry } from "../types/db";

interface HistoryModalProps {
  onClose: () => void;
  onSelectSql: (sql: string) => void;
}

export function HistoryModal({ onClose, onSelectSql }: HistoryModalProps) {
  const [entries, setEntries] = useState<HistoryEntry[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      setEntries(await listQueryHistory(150));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleClear = async () => {
    await clearQueryHistory();
    setEntries([]);
  };

  const filtered = entries.filter(
    (e) =>
      e.sql.toLowerCase().includes(search.toLowerCase()) ||
      e.connection_name.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4" onClick={onClose}>
      <div
        className="w-full max-w-2xl h-[520px] rounded-lg border border-zinc-800 bg-zinc-900 shadow-2xl flex flex-col overflow-hidden text-xs"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-zinc-800 flex items-center justify-between">
          <div className="flex items-center gap-2 font-semibold text-sm">
            <Clock className="w-4 h-4 text-sky-400" />
            Query History
          </div>
          <div className="flex items-center gap-2">
            {entries.length > 0 && (
              <button
                onClick={handleClear}
                className="px-2 py-1 rounded border border-zinc-800 text-zinc-400 hover:text-red-400 hover:border-red-500/30 flex items-center gap-1 cursor-pointer"
              >
                <Trash2 className="w-3 h-3" /> Clear
              </button>
            )}
            <button onClick={onClose} className="text-zinc-400 hover:text-zinc-200 cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-2.5 border-b border-zinc-800">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-2" />
            <input
              autoFocus
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter history by SQL or connection..."
              className="w-full pl-8 pr-3 py-1.5 rounded bg-zinc-950 border border-zinc-800 focus:outline-none focus:border-sky-500"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
          {loading ? (
            <div className="py-8 text-center text-zinc-500">Loading history...</div>
          ) : filtered.length === 0 ? (
            <div className="py-8 text-center text-zinc-500">No query history found.</div>
          ) : (
            filtered.map((item) => (
              <button
                key={item.id}
                onClick={() => {
                  onSelectSql(item.sql);
                  onClose();
                }}
                className="w-full text-left p-2.5 rounded border border-zinc-800/80 bg-zinc-950/60 hover:bg-zinc-800/70 transition cursor-pointer space-y-1"
              >
                <div className="flex items-center justify-between text-[11px] text-zinc-400">
                  <span className="font-medium text-sky-400">{item.connection_name}</span>
                  <span className="font-mono-code">
                    {item.elapsed_ms !== null ? `${item.elapsed_ms} ms • ` : ""}
                    {item.executed_at}
                  </span>
                </div>
                <pre className="font-mono-code text-zinc-200 whitespace-pre-wrap line-clamp-3">
                  {item.sql}
                </pre>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
