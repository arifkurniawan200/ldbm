import { X, Keyboard } from "lucide-react";

interface ShortcutModalProps {
  onClose: () => void;
}

const SHORTCUT_GROUPS = [
  {
    title: "SQL Editor",
    items: [
      { keys: ["Ctrl", "Enter"], desc: "Run selected SQL or full script" },
      { keys: ["Shift", "Alt", "F"], desc: "Format SQL query" },
      { keys: ["Ctrl", "Space"], desc: "Trigger schema & column autocomplete" },
      { keys: ["Ctrl", "Z / Y"], desc: "Undo / Redo editor changes" },
    ],
  },
  {
    title: "Navigation & Tabs",
    items: [
      { keys: ["Ctrl", "K"], desc: "Open Command Palette (tables & actions)" },
      { keys: ["Ctrl", "T"], desc: "New query tab" },
      { keys: ["Ctrl", "W"], desc: "Close active query tab" },
      { keys: ["F1"], desc: "Toggle Keyboard Shortcut Cheatsheet" },
      { keys: ["?"], desc: "Open Cheatsheet (when outside text input)" },
    ],
  },
  {
    title: "Result Grid",
    items: [
      { keys: ["Double-click"], desc: "Inline edit cell (when editing enabled)" },
      { keys: ["Right-click"], desc: "Copy cell/JSON/INSERT, Jump FK, Highlight row" },
      { keys: ["Drag header"], desc: "Reorder columns horizontally" },
      { keys: ["Drag col edge"], desc: "Resize column width" },
    ],
  },
];

export function ShortcutModal({ onClose }: ShortcutModalProps) {
  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-lg border border-zinc-800 bg-zinc-900 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-zinc-800 flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
            <Keyboard className="w-4 h-4 text-sky-400" />
            <span>Keyboard Shortcuts & Tips</span>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded hover:bg-zinc-800 text-zinc-400 hover:text-zinc-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-4 max-h-[70vh] overflow-y-auto text-xs">
          {SHORTCUT_GROUPS.map((group) => (
            <div key={group.title} className="space-y-1.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                {group.title}
              </div>
              <div className="rounded border border-zinc-800 divide-y divide-zinc-800/70 bg-zinc-950/60">
                {group.items.map((item) => (
                  <div key={item.desc} className="px-3 py-2 flex items-center justify-between gap-3">
                    <span className="text-zinc-300">{item.desc}</span>
                    <div className="flex items-center gap-1 shrink-0">
                      {item.keys.map((k) => (
                        <kbd
                          key={k}
                          className="px-1.5 py-0.5 rounded bg-zinc-800 border border-zinc-700 font-mono-code text-[10px] text-zinc-200"
                        >
                          {k}
                        </kbd>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
