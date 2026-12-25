import crypto from "node:crypto";

import { db } from "@forge/db";

import { storage } from "../storage/index.js";
import { projectFileVersionObjectKey } from "../storage/object-key.js";
import { validateProjectPath } from "../files/file-path.js";

export async function persistProjectFile(
  userId: string,
  projectId: string,
  filePath: string,
  content: Buffer,
  contentType?: string,
) {
  const normalizedPath = validateProjectPath(filePath);

  const project = await db.project.findFirst({
    where: {
      id: projectId,
      userId,
    },
    select: { id: true },
  });

  if (!project) {
    throw new Error("Project not found");
  }

  const sha256 = crypto.createHash("sha256").update(content).digest("hex");

  const existing = await db.projectFile.findUnique({
    where: {
      projectId_path: {
        projectId,
        path: normalizedPath,
      },
    },
    include: {
      currentVersion: true,
    },
  });

  if (existing?.currentVersion?.sha256 === sha256) {
    return existing;
  }

  const fileId = existing?.id ?? crypto.randomUUID();
  const nextVersion = existing
    ? (existing.currentVersion?.version ?? 0) + 1
    : 1;

  const objectKey = projectFileVersionObjectKey(projectId, fileId, nextVersion);

  // Upload first. If the upload fails, don't change database state.
  await storage.put(objectKey, content, contentType);

  try {
    return await db.$transaction(async (tx) => {
      const file = existing
        ? await tx.projectFile.update({
            where: { id: existing.id },
            data: {
              objectKey,
              size: content.length,
              sha256,
              contentType,
            },
          })
        : await tx.projectFile.create({
            data: {
              id: fileId,
              projectId,
              path: normalizedPath,
              objectKey,
              size: content.length,
              sha256,
              contentType,
            },
          });

      const version = await tx.fileVersion.create({
        data: {
          fileId: file.id,
          version: nextVersion,
          objectKey,
          size: content.length,
          sha256,
          contentType,
        },
      });

      return tx.projectFile.update({
        where: { id: file.id },
        data: {
          currentVersionId: version.id,
          objectKey,
          size: content.length,
          sha256,
          contentType,
        },
        include: {
          currentVersion: true,
        },
      });
    });
  } catch (error) {
    // Best-effort cleanup of the object if the DB transaction fails.
    await storage.delete(objectKey).catch((cleanupError) => {
      console.error(
        "[project-file] Failed to clean up uploaded object:",
        cleanupError,
      );
    });

    throw error;
  }
}

export async function createProjectFile(
  projectId: string,
  path: string,
  content: Buffer,
  contentType?: string,
) {
  const existingFile = await db.projectFile.findUnique({
    where: {
      projectId_path: {
        projectId,
        path,
      },
    },
  });

  if (existingFile) {
    throw new Error("File already exists");
  }

  const file = await db.projectFile.create({
    data: {
      projectId,
      path,
      objectKey: "pending",
      size: content.length,
      contentType,
      sha256: crypto.createHash("sha256").update(content).digest("hex"),
    },
  });

  const objectKey = projectFileVersionObjectKey(projectId, file.id, 1);

  await storage.put(objectKey, content, contentType);

  return db.projectFile.update({
    where: {
      id: file.id,
    },
    data: {
      objectKey,
    },
  });
}
