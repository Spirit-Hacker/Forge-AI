"use client";

import Editor, { type Monaco } from "@monaco-editor/react";

interface CodeEditorProps {
  value: string;
  language?: string;
  onChange?: (value: string) => void;
}

function defineForgeTheme(monaco: Monaco) {
  monaco.editor.defineTheme("forge-dark", {
    base: "vs-dark",
    inherit: true,
    rules: [
      { token: "keyword", foreground: "C586C0" },
      { token: "string", foreground: "CE9178" },
      { token: "number", foreground: "B5CEA8" },
      { token: "comment", foreground: "6A9955" },
      { token: "type", foreground: "4EC9B0" },
      { token: "type.identifier", foreground: "4EC9B0" },
      { token: "identifier", foreground: "D4D4D4" },
      { token: "delimiter", foreground: "D4D4D4" },
      { token: "tag", foreground: "569CD6" },
      { token: "attribute.name", foreground: "9CDCFE" },
      { token: "attribute.value", foreground: "CE9178" },
    ],
    colors: {
      "editor.background": "#09090B",
      "editor.foreground": "#D4D4D4",
      "editorLineNumber.foreground": "#52525B",
      "editorLineNumber.activeForeground": "#A1A1AA",
      "editorIndentGuide.background1": "#27272A",
      "editorIndentGuide.activeBackground1": "#52525B",
      "editorBracketMatch.border": "#71717A",
    },
  });
}

function configureMonaco(monaco: Monaco) {
  defineForgeTheme(monaco);
  const compilerOptions = {
    target: monaco.languages.typescript.ScriptTarget.ESNext,
    module: monaco.languages.typescript.ModuleKind.ESNext,
    moduleResolution: monaco.languages.typescript.ModuleResolutionKind.NodeJs,

    jsx: monaco.languages.typescript.JsxEmit.ReactJSX,

    allowJs: true,
    checkJs: false,
    allowNonTsExtensions: true,
    esModuleInterop: true,
    allowSyntheticDefaultImports: true,
    resolveJsonModule: true,
    noEmit: true,
    strict: true,
  };

  monaco.languages.typescript.typescriptDefaults.setCompilerOptions(
    compilerOptions,
  );

  monaco.languages.typescript.javascriptDefaults.setCompilerOptions({
    ...compilerOptions,
    allowJs: true,
    checkJs: false,
    noEmit: true,
  });
}

export default function CodeEditor({
  value,
  language = "plaintext",
  onChange,
}: CodeEditorProps) {
  console.log("Language Extension:", language);
  return (
    <div className="h-full w-full">
      <Editor
        height="100%"
        theme="forge-dark"
        language={language}
        value={value}
        beforeMount={configureMonaco}
        onChange={(value) => onChange?.(value ?? "")}
        options={{
          minimap: {
            enabled: false,
          },
          fontSize: 14,
          fontFamily: "'JetBrains Mono', 'Fira Code', Consolas, monospace",
          fontLigatures: true,
          automaticLayout: true,
          padding: {
            top: 12,
          },
          scrollBeyondLastLine: false,
          tabSize: 2,
          insertSpaces: true,
          wordWrap: "off",
          smoothScrolling: true,
          cursorSmoothCaretAnimation: "on",
          renderLineHighlight: "all",
          bracketPairColorization: {
            enabled: true,
          },
          guides: {
            bracketPairs: true,
            indentation: true,
          },
        }}
      />
    </div>
  );
}
