import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";

import { config } from "../config.js";
import { resolveWorkspacePath } from "./path-validator.js";

export interface WorkspaceEntry {
  name: string;
  path: string;
  type: "file" | "directory";
  size: number;
  modifiedAt: string;
}

async function ensureWorkspaceRoot() {
  await fs.mkdir(config.workspaceRoot, { recursive: true });

  const stat = await fs.lstat(config.workspaceRoot);

  if (!stat.isDirectory() || stat.isSymbolicLink()) {
    throw new Error("Invalid workspace root");
  }
}

/**
 * Reject symlinks in every existing path component.
 * This protects file operations from following a symlink
 * outside the project workspace.
 */
async function assertSafePath(target: string) {
  await ensureWorkspaceRoot();

  const root = path.resolve(config.workspaceRoot);
  const relative = path.relative(root, target);

  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
    if (!relative) return;
    throw new Error("Path escapes workspace");
  }

  const parts = relative.split(path.sep);
  let current = root;

  for (const part of parts) {
    current = path.join(current, part);

    try {
      const stat = await fs.lstat(current);

      if (stat.isSymbolicLink()) {
        throw new Error("Symbolic links are not allowed");
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        break;
      }

      throw error;
    }
  }
}

export async function listFiles(
  relativePath = "root",
): Promise<WorkspaceEntry[]> {
  await ensureWorkspaceRoot();

  const directory =
    relativePath === "root"
      ? config.workspaceRoot
      : resolveWorkspacePath(config.workspaceRoot, relativePath);

  if (relativePath !== "root") {
    await assertSafePath(directory);
  }

  const stat = await fs.lstat(directory);

  if (!stat.isDirectory() || stat.isSymbolicLink()) {
    throw new Error("Path is not a directory");
  }

  const entries = await fs.readdir(directory, {
    withFileTypes: true,
  });

  const results: WorkspaceEntry[] = [];

  for (const entry of entries) {
    const absolutePath = path.join(directory, entry.name);
    const entryStat = await fs.lstat(absolutePath);

    // Never follow or expose symlinks through the file explorer.
    if (entryStat.isSymbolicLink()) {
      continue;
    }

    if (!entryStat.isFile() && !entryStat.isDirectory()) {
      continue;
    }

    const entryPath =
      relativePath === "root" ? entry.name : `${relativePath}/${entry.name}`;

    results.push({
      name: entry.name,
      path: entryPath,
      type: entryStat.isDirectory() ? "directory" : "file",
      size: entryStat.isFile() ? entryStat.size : 0,
      modifiedAt: entryStat.mtime.toISOString(),
    });
  }

  return results.sort((a, b) => {
    if (a.type !== b.type) {
      return a.type === "directory" ? -1 : 1;
    }

    return a.name.localeCompare(b.name);
  });
}

export async function readFile(relativePath: string): Promise<Buffer> {
  const target = resolveWorkspacePath(config.workspaceRoot, relativePath);

  await assertSafePath(target);

  const stat = await fs.lstat(target);

  if (!stat.isFile() || stat.isSymbolicLink()) {
    throw new Error("Target is not a regular file");
  }

  if (stat.size > config.maxFileSizeBytes) {
    throw new Error("File exceeds maximum allowed size");
  }

  return fs.readFile(target);
}

export async function writeFile(
  relativePath: string,
  content: Buffer,
): Promise<void> {
  if (content.length > config.maxFileSizeBytes) {
    throw new Error("File exceeds maximum allowed size");
  }

  const target = resolveWorkspacePath(config.workspaceRoot, relativePath);

  await assertSafePath(target);

  await fs.mkdir(path.dirname(target), {
    recursive: true,
  });

  // Check again after directory creation.
  await assertSafePath(target);

  try {
    const stat = await fs.lstat(target);

    if (!stat.isFile() || stat.isSymbolicLink()) {
      throw new Error("Unsafe file destination");
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      throw error;
    }
  }

  const tempPath = path.join(
    path.dirname(target),
    `.forge-${crypto.randomUUID()}.tmp`,
  );

  try {
    await fs.writeFile(tempPath, content, {
      flag: "wx",
      mode: 0o600,
    });

    await fs.rename(tempPath, target);
  } finally {
    await fs.rm(tempPath, { force: true });
  }
}

export async function createDirectory(relativePath: string) {
  const target = resolveWorkspacePath(config.workspaceRoot, relativePath);

  await assertSafePath(target);

  await fs.mkdir(target, {
    recursive: true,
  });

  await assertSafePath(target);
}

export async function deleteFile(relativePath: string) {
  const target = resolveWorkspacePath(config.workspaceRoot, relativePath);

  await assertSafePath(target);

  const stat = await fs.lstat(target);

  if (stat.isSymbolicLink()) {
    throw new Error("Symbolic links cannot be deleted through this API");
  }

  if (!stat.isFile()) {
    throw new Error("Only files can be deleted through this endpoint");
  }

  await fs.unlink(target);
}

export async function renameFile(oldPath: string, newPath: string) {
  const source = resolveWorkspacePath(config.workspaceRoot, oldPath);

  const destination = resolveWorkspacePath(config.workspaceRoot, newPath);

  await assertSafePath(source);
  await assertSafePath(destination);

  const sourceStat = await fs.lstat(source);

  if (!sourceStat.isFile() || sourceStat.isSymbolicLink()) {
    throw new Error("Source must be a regular file");
  }

  await fs.mkdir(path.dirname(destination), {
    recursive: true,
  });

  await assertSafePath(destination);

  try {
    await fs.lstat(destination);
    throw new Error("Destination already exists");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      throw error;
    }
  }

  await fs.rename(source, destination);
}
