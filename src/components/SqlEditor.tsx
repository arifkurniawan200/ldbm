import { useEffect, useRef } from "react";
import { EditorState } from "@codemirror/state";
import { EditorView, keymap, lineNumbers, highlightActiveLine } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { MySQL, PostgreSQL, SQLite, sql } from "@codemirror/lang-sql";
import { autocompletion } from "@codemirror/autocomplete";
import { oneDark } from "@codemirror/theme-one-dark";
import type { DbKind } from "../types/db";

interface SqlEditorProps {
  value: string;
  onChange: (value: string) => void;
  onExecute: (selectedOrFullSql: string) => void;
  onFormat?: () => void;
  dialect: DbKind;
  schemaTables?: Record<string, string[]>;
  defaultTable?: string;
  isDark?: boolean;
}

export function SqlEditor({
  value,
  onChange,
  onExecute,
  onFormat,
  dialect,
  schemaTables = {},
  defaultTable,
  isDark = true,
}: SqlEditorProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onExecuteRef = useRef(onExecute);
  const onChangeRef = useRef(onChange);
  const onFormatRef = useRef(onFormat);

  onExecuteRef.current = onExecute;
  onChangeRef.current = onChange;
  onFormatRef.current = onFormat;

  useEffect(() => {
    if (!containerRef.current) return;

    const runShortcut = keymap.of([
      {
        key: "Mod-Enter",
        run: (view) => {
          const sel = view.state.selection.main;
          const text = sel.empty
            ? view.state.doc.toString()
            : view.state.sliceDoc(sel.from, sel.to);
          onExecuteRef.current(text);
          return true;
        },
      },
      {
        key: "Shift-Alt-f",
        run: () => {
          onFormatRef.current?.();
          return true;
        },
      },
    ]);

    const extensions = [
      lineNumbers(),
      highlightActiveLine(),
      history(),
      autocompletion(),
      runShortcut,
      keymap.of([...defaultKeymap, ...historyKeymap]),
      sql({
        dialect: dialect === "postgres" ? PostgreSQL : dialect === "mysql" ? MySQL : SQLite,
        schema: schemaTables,
        defaultTable,
        upperCaseKeywords: true,
      }),
      EditorView.updateListener.of((update) => {
        if (update.docChanged) {
          onChangeRef.current(update.state.doc.toString());
        }
      }),
      EditorView.theme({
        "&": {
          height: "100%",
          fontSize: "13px",
          fontFamily: '"Cascadia Code", "JetBrains Mono", ui-monospace, monospace',
        },
        ".cm-scroller": { overflow: "auto" },
        ".cm-gutters": {
          borderRight: "1px solid rgba(161,161,170,0.15)",
          backgroundColor: "transparent",
        },
      }),
    ];

    if (isDark) {
      extensions.push(oneDark);
    }

    const state = EditorState.create({
      doc: value,
      extensions,
    });

    const view = new EditorView({
      state,
      parent: containerRef.current,
    });
    viewRef.current = view;

    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, [dialect, isDark, defaultTable, JSON.stringify(schemaTables)]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current !== value) {
      view.dispatch({
        changes: { from: 0, to: current.length, insert: value },
      });
    }
  }, [value]);

  return <div ref={containerRef} className="h-full w-full overflow-hidden" />;
}
