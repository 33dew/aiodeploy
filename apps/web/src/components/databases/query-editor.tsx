import { useEffect, useRef } from "react";
import { monaco } from "@/lib/monaco";

export type QueryEditorProps = {
  language: string;
  value: string;
  onChange: (value: string) => void;
  onRun: () => void;
};

export default function QueryEditor({ language, value, onChange, onRun }: QueryEditorProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const callbacks = useRef({ onChange, onRun });
  callbacks.current = { onChange, onRun };
  const initial = useRef({ value, language });

  useEffect(() => {
    if (!containerRef.current) {
      return;
    }
    const model = monaco.editor.createModel(initial.current.value, initial.current.language);
    const editor = monaco.editor.create(containerRef.current, {
      model,
      theme: "aio-dark",
      automaticLayout: true,
      minimap: { enabled: false },
      fontFamily: "'JetBrains Mono Variable', 'JetBrains Mono', monospace",
      fontSize: 12.5,
      lineHeight: 21,
      scrollBeyondLastLine: false,
      padding: { top: 10, bottom: 10 },
      tabSize: 2,
      wordWrap: "on",
      lineNumbersMinChars: 3,
      renderLineHighlight: "none",
      overviewRulerLanes: 0,
      scrollbar: { alwaysConsumeMouseWheel: false },
    });
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () =>
      callbacks.current.onRun(),
    );
    editor.onDidChangeModelContent(() => callbacks.current.onChange(editor.getValue()));
    editorRef.current = editor;
    editor.focus();
    return () => {
      model.dispose();
      editor.dispose();
      editorRef.current = null;
    };
  }, []);

  useEffect(() => {
    const model = editorRef.current?.getModel();
    if (model && model.getValue() !== value) {
      model.setValue(value);
    }
  }, [value]);

  return <div ref={containerRef} className="data-editor" />;
}
