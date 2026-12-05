const LANGUAGE_MAP: Record<string, string> = {
  ts: "typescript",
  tsx: "typescript",
  js: "javascript",
  jsx: "javascript",

  json: "json",
  jsonc: "json",

  html: "html",
  css: "css",
  scss: "scss",
  less: "less",

  md: "markdown",
  mdx: "markdown",

  py: "python",
  sql: "sql",

  yaml: "yaml",
  yml: "yaml",

  sh: "shell",
  bash: "shell",

  xml: "xml",
  svg: "xml",

  java: "java",
  go: "go",
  rs: "rust",
  cpp: "cpp",
  c: "c",
  cs: "csharp",

  graphql: "graphql",
  prisma: "prisma",
};

export function getEditorLanguage(filePath: string): string {
  const fileName = filePath.split("/").pop()?.toLowerCase() ?? "";

  if (fileName === "dockerfile") return "dockerfile";
  if (fileName === "makefile") return "makefile";
  if (fileName === ".env" || fileName.startsWith(".env.")) {
    return "dotenv";
  }

  const extension = fileName.split(".").pop() ?? "";

  return LANGUAGE_MAP[extension] ?? "plaintext";
}
