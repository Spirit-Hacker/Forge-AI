import path from "node:path";

export function validateRelativePath(input: string): string {
  if (typeof input !== "string" || input.length === 0) {
    throw new Error("File path is required");
  }

  if (input.includes("\0")) {
    throw new Error("Invalid file path");
  }

  const normalized = input.replaceAll("\\", "/");

  if (normalized.startsWith("/") || /^[a-zA-Z]:/.test(normalized)) {
    throw new Error("Absolute paths are not allowed");
  }

  const parts = normalized.split("/");

  if (
    parts.some(
      (part) => !part || part === "." || part === ".." || part.includes("\0"),
    )
  ) {
    throw new Error("Invalid file path");
  }

  return parts.join("/");
}

export function resolveWorkspacePath(
  workspaceRoot: string,
  relativePath: string,
): string {
  const safePath = validateRelativePath(relativePath);
  const root = path.resolve(workspaceRoot);
  const target = path.resolve(root, safePath);

  if (!target.startsWith(`${root}${path.sep}`)) {
    throw new Error("Path escapes workspace");
  }

  return target;
}
