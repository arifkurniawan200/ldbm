import { useEffect, useState } from "react";
import { Bookmark, Clock, Search, Trash2, X } from "lucide-react";
import {
  clearQueryHistory,
  deleteQuerySnippet,
  listQueryHistory,
  listQuerySnippets,
} from "../services/ipc";
import type { HistoryEntry, SavedQuery } from "../types/db";

interface HistoryModalProps {
  onClose: () => void;
  onSelectSql: (sql: string) => void;
}

export function HistoryModal({ onClose, onSelectSql }: HistoryModalProps) {
  const [tab, setTab] = useState<"history" | "snippets">("history");
  const [entries, setEntries] = useState<HistoryEntry[]>([]);
  const [snippets, setSnippets] = useState<SavedQuery[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const [h, s] = await Promise.all([listQueryHistory(150), listQuerySnippets()]);
      setEntries(h);
      setSnippets(s);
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

  const handleDeleteSnippet = async (id: number) => {
    await deleteQuerySnippet(id);
    setSnippets((prev) => prev.filter((s) => s.id !== id));
  };

  const filteredHistory = entries.filter(
    (e) =>
      e.sql.toLowerCase().includes(search.toLowerCase()) ||
      e.connection_name.toLowerCase().includes(search.toLowerCase())
  );

  const filteredSnippets = snippets.filter(
    (s) =>
      s.title.toLowerCase().includes(search.toLowerCase()) ||
      s.sql.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4" onClick={onClose}>
      <div
        className="w-full max-w-2xl h-[520px] rounded-lg border border-zinc-800 bg-zinc-900 shadow-2xl flex flex-col overflow-hidden text-xs"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-2.5 border-b border-zinc-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setTab("history")}
              className={`px-2.5 py-1 rounded flex items-center gap-1.5 font-semibold cursor-pointer ${
                tab === "history"
                  ? "bg-zinc-800 text-sky-400"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <Clock className="w-3.5 h-3.5" /> History
            </button>
            <button
              onClick={() => setTab("snippets")}
              className={`px-2.5 py-1 rounded flex items-center gap-1.5 font-semibold cursor-pointer ${
                tab === "snippets"
                  ? "bg-zinc-800 text-amber-400"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <Bookmark className="w-3.5 h-3.5" /> Saved Snippets ({snippets.length})
            </button>
          </div>
          <div className="flex items-center gap-2">
            {tab === "history" && entries.length > 0 && (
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
              placeholder={
                tab === "history"
                  ? "Filter history by SQL or connection..."
                  : "Filter saved snippets by title or SQL..."
              }
              className="w-full pl-8 pr-3 py-1.5 rounded bg-zinc-950 border border-zinc-800 focus:outline-none focus:border-sky-500"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
          {loading ? (
            <div className="py-8 text-center text-zinc-500">Loading...</div>
          ) : tab === "history" ? (
            filteredHistory.length === 0 ? (
              <div className="py-8 text-center text-zinc-500">No query history found.</div>
            ) : (
              filteredHistory.map((item) => (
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
            )
          ) : filteredSnippets.length === 0 ? (
            <div className="py-8 text-center text-zinc-500">
              No saved snippets yet. Click <b>Save</b> in the SQL toolbar to save a query.
            </div>
          ) : (
            filteredSnippets.map((snip) => (
              <div
                key={snip.id}
                onClick={() => {
                  onSelectSql(snip.sql);
                  onClose();
                }}
                className="p-2.5 rounded border border-zinc-800/80 bg-zinc-950/60 hover:bg-zinc-800/70 transition cursor-pointer space-y-1"
              >
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-amber-400">{snip.title}</span>
                  <div className="flex items-center gap-2 text-zinc-500">
                    <span className="font-mono-code">{snip.created_at}</span>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteSnippet(snip.id);
                      }}
                      className="hover:text-red-400 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
                <pre className="font-mono-code text-zinc-200 whitespace-pre-wrap line-clamp-3">
                  {snip.sql}
                </pre>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
