import { useEffect, useRef } from "react";
import * as monaco from "monaco-editor/esm/vs/editor/editor.api.js";
import "monaco-editor/min/vs/editor/editor.main.css";
import "monaco-editor/esm/vs/basic-languages/html/html.contribution.js";
import "monaco-editor/esm/vs/language/json/monaco.contribution.js";
import EditorWorker from "monaco-editor/esm/vs/editor/editor.worker?worker";
import JsonWorker from "monaco-editor/esm/vs/language/json/json.worker?worker";

window.MonacoEnvironment = {
  getWorker(_, label) {
    return label === "json" ? new JsonWorker() : new EditorWorker();
  },
};
export default function RawSource({ value, language }: { value: string; language: string }) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const editor = monaco.editor.create(root.current!, {
      value,
      language,
      theme: "vs-dark",
      minimap: { enabled: false },
      scrollBeyondLastLine: false,
      automaticLayout: true,
      readOnly: true,
      fontSize: 13,
      wordWrap: "on",
    });
    return () => {
      const model = editor.getModel();
      editor.dispose();
      model?.dispose();
    };
  }, [value, language]);
  return <div ref={root} id="academic-raw-content" className="academic-raw-pane academic-raw-editor" />;
}
