import { useEffect, useRef } from "react";
import { Compartment, EditorState, StateEffect, StateField } from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  keymap,
  lineNumbers,
  highlightActiveLine,
} from "@codemirror/view";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { MySQL, PostgreSQL, SQLite, sql } from "@codemirror/lang-sql";
import { autocompletion } from "@codemirror/autocomplete";
import { oneDark } from "@codemirror/theme-one-dark";
import type { DbKind } from "../types/db";

const setErrorLineEffect = StateEffect.define<number | null>();

const errorLineDecoration = Decoration.line({
  attributes: {
    style: "background-color: rgba(239, 68, 68, 0.16); border-left: 2px solid #ef4444;",
  },
});

const errorLineField = StateField.define<DecorationSet>({
  create() {
    return Decoration.none;
  },
  update(decorations, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setErrorLineEffect)) {
        if (effect.value === null || effect.value < 1 || effect.value > tr.state.doc.lines) {
          return Decoration.none;
        }
        const line = tr.state.doc.line(effect.value);
        return Decoration.set([errorLineDecoration.range(line.from)]);
      }
    }
    return decorations.map(tr.changes);
  },
  provide: (f) => EditorView.decorations.from(f),
});

interface SqlEditorProps {
  value: string;
  onChange: (value: string) => void;
  onExecute: (selectedOrFullSql: string) => void;
  onFormat?: () => void;
  dialect: DbKind;
  schemaTables?: Record<string, string[]>;
  defaultTable?: string;
  isDark?: boolean;
  errorLine?: number | null;
  jumpToLocation?: { line: number; col: number; nonce: number } | null;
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
  errorLine = null,
  jumpToLocation = null,
}: SqlEditorProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const sqlCompartmentRef = useRef(new Compartment());
  const themeCompartmentRef = useRef(new Compartment());
  const lastEmittedRef = useRef<string>(value);
  const onExecuteRef = useRef(onExecute);
  const onChangeRef = useRef(onChange);
  const onFormatRef = useRef(onFormat);

  onExecuteRef.current = onExecute;
  onChangeRef.current = onChange;
  onFormatRef.current = onFormat;

  const buildSqlExtension = () =>
    sql({
      dialect: dialect === "postgres" ? PostgreSQL : dialect === "mysql" ? MySQL : SQLite,
      schema: schemaTables,
      defaultTable,
      upperCaseKeywords: true,
    });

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
      errorLineField,
      runShortcut,
      keymap.of([...defaultKeymap, ...historyKeymap]),
      sqlCompartmentRef.current.of(buildSqlExtension()),
      themeCompartmentRef.current.of(isDark ? oneDark : []),
      EditorView.updateListener.of((update) => {
        if (update.docChanged) {
          const next = update.state.doc.toString();
          lastEmittedRef.current = next;
          onChangeRef.current(next);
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
  }, []);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: sqlCompartmentRef.current.reconfigure(buildSqlExtension()),
    });
  }, [dialect, defaultTable, JSON.stringify(schemaTables)]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: themeCompartmentRef.current.reconfigure(isDark ? oneDark : []),
    });
  }, [isDark]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    if (value === lastEmittedRef.current) return;
    lastEmittedRef.current = value;
    const current = view.state.doc.toString();
    if (current !== value) {
      view.dispatch({
        changes: { from: 0, to: current.length, insert: value },
      });
    }
  }, [value]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: setErrorLineEffect.of(errorLine ?? null),
    });
  }, [errorLine]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view || !jumpToLocation) return;
    const targetLine = Math.min(Math.max(1, jumpToLocation.line), view.state.doc.lines);
    const lineInfo = view.state.doc.line(targetLine);
    const pos = Math.min(lineInfo.from + Math.max(0, jumpToLocation.col - 1), lineInfo.to);
    view.dispatch({
      selection: { anchor: pos },
      effects: EditorView.scrollIntoView(pos, { y: "center" }),
    });
    view.focus();
  }, [jumpToLocation]);

  return <div ref={containerRef} className="h-full w-full overflow-hidden" />;
}
