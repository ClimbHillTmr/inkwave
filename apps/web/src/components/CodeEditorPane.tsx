import { useEffect, useRef } from "react";
import { EditorState } from "@codemirror/state";
import { EditorView, basicSetup } from "codemirror";
import { javascript } from "@codemirror/lang-javascript";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { linter, type Diagnostic } from "@codemirror/lint";
import { tags } from "@lezer/highlight";

interface Props {
  value: string;
  onChange: (next: string) => void;
  errors: string[];
  theme: "light" | "dark";
}

export function CodeEditorPane({ value, onChange, errors, theme }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const isExternalRef = useRef(false);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const errorsRef = useRef(errors);
  errorsRef.current = errors;

  useEffect(() => {
    if (!containerRef.current) return;
    const cmTheme = EditorView.theme(
      {
        "&": {
          height: "100%",
          fontSize: "12.5px",
          backgroundColor: "var(--surface)",
          color: "var(--ink)"
        },
        ".cm-scroller": {
          fontFamily: "var(--mono)",
          lineHeight: "1.55"
        },
        ".cm-gutters": {
          backgroundColor: "var(--surface-subtle)",
          color: "var(--muted)",
          borderRight: "1px solid var(--line)"
        },
        ".cm-activeLine": {
          backgroundColor: "var(--accent-soft)"
        },
        ".cm-activeLineGutter": {
          backgroundColor: "var(--accent-soft)"
        }
      },
      { dark: theme === "dark" }
    );

    const lintExt = linter((view) => {
      const errs = errorsRef.current;
      if (!errs || errs.length === 0) return [];
      const docLen = view.state.doc.length;
      const diags: Diagnostic[] = errs.map((msg) => ({
        from: 0,
        to: Math.min(docLen, 20),
        severity: "error",
        message: msg
      }));
      return diags;
    });

    const hlStyle = HighlightStyle.define([
      { tag: tags.propertyName, color: theme === "dark" ? "#8bcac8" : "#205b6d", fontWeight: "600" },
      { tag: tags.string, color: theme === "dark" ? "#a8cfc1" : "#3e6965" },
      { tag: tags.number, color: theme === "dark" ? "#f0a368" : "#b45309" },
      { tag: tags.bool, color: theme === "dark" ? "#d2b495" : "#765e4c" },
      { tag: tags.comment, color: theme === "dark" ? "#7a99a1" : "#64748b", fontStyle: "italic" },
      { tag: tags.punctuation, color: theme === "dark" ? "#9cbbc2" : "#506872" }
    ]);

    const state = EditorState.create({
      doc: value,
      extensions: [
        basicSetup,
        javascript(),
        syntaxHighlighting(hlStyle),
        cmTheme,
        lintExt,
        EditorView.updateListener.of((update) => {
          if (update.docChanged && !isExternalRef.current) {
            onChangeRef.current(update.state.doc.toString());
          }
        })
      ]
    });

    const view = new EditorView({
      state,
      parent: containerRef.current
    });
    viewRef.current = view;

    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, [theme]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (value !== current) {
      isExternalRef.current = true;
      view.dispatch({
        changes: { from: 0, to: current.length, insert: value }
      });
      isExternalRef.current = false;
    }
  }, [value]);

  return (
    <div className="flex flex-col h-full min-h-[380px]">
      <div
        ref={containerRef}
        className="flex-1 overflow-auto rounded-md border border-[var(--line)]"
      />
      {errors.length > 0 && (
        <div
          className="mt-2 p-2.5 rounded-md text-xs font-mono-code"
          style={{ background: "var(--danger-soft)", color: "var(--danger)" }}
        >
          {errors.map((e, i) => (
            <div key={i}>• {e}</div>
          ))}
        </div>
      )}
    </div>
  );
}
