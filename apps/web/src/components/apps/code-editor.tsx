import { useEffect, useRef } from "react";
import { languageFor, languageLabel, monaco } from "@/lib/monaco";

export type CodeEditorProps = {
  path: string;
  value: string;
  onChange: (value: string) => void;
  onSave: () => void;
  onLanguage?: (label: string) => void;
};

export default function CodeEditor({ path, value, onChange, onSave, onLanguage }: CodeEditorProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const callbacks = useRef({ onChange, onSave, onLanguage });
  callbacks.current = { onChange, onSave, onLanguage };
  const valueRef = useRef(value);
  valueRef.current = value;

  useEffect(() => {
    if (!containerRef.current) {
      return;
    }
    const editor = monaco.editor.create(containerRef.current, {
      theme: "aio-dark",
      automaticLayout: true,
      minimap: { enabled: false },
      fontFamily: "'JetBrains Mono Variable', 'JetBrains Mono', monospace",
      fontSize: 12.5,
      lineHeight: 21,
      scrollBeyondLastLine: false,
      padding: { top: 10, bottom: 10 },
      tabSize: 2,
      renderWhitespace: "selection",
    });
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () =>
      callbacks.current.onSave(),
    );
    editor.onDidChangeModelContent(() => callbacks.current.onChange(editor.getValue()));
    editorRef.current = editor;
    return () => {
      editor.getModel()?.dispose();
      editor.dispose();
      editorRef.current = null;
    };
  }, []);

  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) {
      return;
    }
    const language = languageFor(path);
    callbacks.current.onLanguage?.(languageLabel(language));
    const previous = editor.getModel();
    const model = monaco.editor.createModel(valueRef.current, language);
    editor.setModel(model);
    previous?.dispose();
    editor.focus();
  }, [path]);

  useEffect(() => {
    const model = editorRef.current?.getModel();
    if (model && model.getValue() !== value) {
      model.setValue(value);
    }
  }, [value]);

  return <div ref={containerRef} className="h-[min(560px,60dvh)] min-h-[320px] w-full" />;
}
