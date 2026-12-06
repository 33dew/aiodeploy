import * as monaco from "monaco-editor";
import EditorWorker from "monaco-editor/editor/editor.worker?worker";
import CssWorker from "monaco-editor/languages/features/css/css.worker?worker";
import HtmlWorker from "monaco-editor/languages/features/html/html.worker?worker";
import JsonWorker from "monaco-editor/languages/features/json/json.worker?worker";
import TsWorker from "monaco-editor/languages/features/typescript/ts.worker?worker";

self.MonacoEnvironment = {
  getWorker(_workerId: string, label: string) {
    if (label === "json") return new JsonWorker();
    if (label === "css" || label === "scss" || label === "less") return new CssWorker();
    if (label === "html" || label === "handlebars" || label === "razor") return new HtmlWorker();
    if (label === "typescript" || label === "javascript") return new TsWorker();
    return new EditorWorker();
  },
};

monaco.editor.defineTheme("aio-dark", {
  base: "vs-dark",
  inherit: true,
  rules: [],
  colors: {
    "editor.background": "#07090b",
    "editorGutter.background": "#07090b",
    "editorLineNumber.foreground": "#4a535e",
    "editor.lineHighlightBackground": "#11151a",
  },
});

monaco.typescript.typescriptDefaults.setDiagnosticsOptions({
  noSemanticValidation: true,
});
monaco.typescript.javascriptDefaults.setDiagnosticsOptions({
  noSemanticValidation: true,
});

const SPECIAL_FILES: Record<string, string> = {
  dockerfile: "dockerfile",
  makefile: "plaintext",
  ".env": "ini",
  caddyfile: "plaintext",
};

export function languageFor(path: string): string {
  const name = path.split("/").pop()?.toLowerCase() ?? "";
  if (SPECIAL_FILES[name]) {
    return SPECIAL_FILES[name];
  }
  if (name.startsWith(".env")) {
    return "ini";
  }
  const extension = name.includes(".") ? `.${name.split(".").pop()}` : "";
  const match = monaco.languages
    .getLanguages()
    .find((language) => language.extensions?.includes(extension));
  return match?.id ?? "plaintext";
}

export function languageLabel(id: string): string {
  const language = monaco.languages.getLanguages().find((item) => item.id === id);
  return language?.aliases?.[0] ?? id;
}

export { monaco };
