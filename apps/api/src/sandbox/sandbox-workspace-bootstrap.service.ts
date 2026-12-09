import { db } from "@forge/db";

import { storage } from "../storage/index.js";
import { sandboxClient } from "./sandbox-client.js";

export interface WorkspaceBootstrapResult {
  projectId: string;
  restoredFiles: number;
  restoredBytes: number;
}

export async function restoreProjectWorkspace(
  userId: string,
  projectId: string,
): Promise<WorkspaceBootstrapResult> {
  const project = await db.project.findFirst({
    where: {
      id: projectId,
      userId,
    },
    select: {
      id: true,
    },
  });

  if (!project) {
    throw new Error("Project not found");
  }

  const healthy = await sandboxClient.health(projectId);

  if (!healthy) {
    throw new Error(`Sandbox is not healthy for project ${projectId}`);
  }

  const files = await db.projectFile.findMany({
    where: {
      projectId,
    },
    include: {
      currentVersion: true,
    },
    orderBy: {
      path: "asc",
    },
  });

  let restoredFiles = 0;
  let restoredBytes = 0;

  for (const file of files) {
    if (!file.currentVersion) {
      continue;
    }

    const content = await storage.get(file.currentVersion.objectKey);

    await sandboxClient.writeFile(projectId, file.path, content);

    restoredFiles += 1;
    restoredBytes += content.length;
  }

  console.log(
    `[sandbox-bootstrap] Restored ${restoredFiles} files ` +
      `(${restoredBytes} bytes) for project ${projectId}`,
  );

  return {
    projectId,
    restoredFiles,
    restoredBytes,
  };
}
