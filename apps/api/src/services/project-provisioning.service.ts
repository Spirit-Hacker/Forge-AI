import { db } from "@forge/db";

import { executionManager } from "../execution/execution-manager.js";
import { processManager } from "../execution/process-manager.js";
import { provisionProjectRuntime } from "../execution/project-runtime.service.js";

import {
  markInitialTaskReady,
  markInitialTaskFailed,
} from "./agent-task.service.js";

import {
  INSTALLCOMMAND,
  PREVIEWCOMMAND,
} from "../execution/preview-command.js";

import { scaffoldViteReactProject } from "../scaffolding/project-scaffolder.js";

const INSTALL_TIMEOUT_MS = 10 * 60 * 1000;
const PREVIEW_TIMEOUT_MS = 60 * 1000;
const POLL_INTERVAL_MS = 1000;

const provisioningProjects = new Set<string>();

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function getProcessLogs(stdout: string, stderr: string) {
  return [stdout, stderr].filter(Boolean).join("\n").slice(-4000);
}

async function updateProvisioningStatus(
  projectId: string,
  status:
    | "CREATING"
    | "PROVISIONING"
    | "CREATING_WORKSPACE"
    | "STARTING_CONTAINER"
    | "GENERATING_FILES"
    | "STARTING_WATCHER"
    | "INSTALLING_DEPENDENCIES"
    | "STARTING_PREVIEW"
    | "CHECKING_PREVIEW"
    | "READY"
    | "FAILED",
  message: string,
  additionalData: {
    provisioningError?: string | null;
    provisioningStartedAt?: Date;
    provisioningCompletedAt?: Date | null;
  } = {},
) {
  await db.project.update({
    where: {
      id: projectId,
    },
    data: {
      provisioningStatus: status,
      provisioningMessage: message,
      ...additionalData,
    },
  });
}

async function waitForManagedProcess(
  projectId: string,
  processId: string,
  timeoutMs: number,
) {
  const startedAt = Date.now();

  let lastPersistedLogs = "";

  while (Date.now() - startedAt < timeoutMs) {
    const process = processManager.get(projectId, processId);

    if (!process) {
      throw new Error("Managed process could not be found");
    }

    const logs = getProcessLogs(process.stdout, process.stderr);

    if (logs && logs !== lastPersistedLogs) {
      lastPersistedLogs = logs;

      await db.project.update({
        where: {
          id: projectId,
        },
        data: {
          provisioningMessage: logs,
        },
      });
    }

    if (
      process.status === "exited" ||
      process.status === "failed" ||
      process.status === "stopped"
    ) {
      if (process.exitCode !== 0 || process.status !== "exited") {
        throw new Error(
          process.stderr ||
            process.stdout ||
            `Process failed with status ${process.status}`,
        );
      }

      return process;
    }

    await sleep(POLL_INTERVAL_MS);
  }

  // Avoid leaving a timed-out installation process running.
  try {
    await processManager.stop(projectId, processId);
  } catch (error) {
    console.error("[provisioning] Failed to stop timed-out process", error);
  }

  throw new Error(
    `Process timed out after ${Math.round(timeoutMs / 1000)} seconds`,
  );
}

async function waitForPreview(
  projectId: string,
  processId: string,
  timeoutMs: number,
) {
  const environment = executionManager.get(projectId);

  if (!environment) {
    throw new Error("Project execution environment not found");
  }

  const startedAt = Date.now();

  while (Date.now() - startedAt < timeoutMs) {
    const process = processManager.get(projectId, processId);

    if (!process) {
      throw new Error("Preview process could not be found");
    }

    if (process.status === "failed" || process.status === "exited") {
      throw new Error(
        process.stderr ||
          process.stdout ||
          "Preview server exited before becoming ready",
      );
    }

    // Check Vite from inside the project container.
    const healthCheck = await environment.exec(
      `node -e 'fetch("http://127.0.0.1:5173").then((response) => process.exit(response.ok ? 0 : 1)).catch(() => process.exit(1))'`,
    );

    if (healthCheck.exitCode === 0) {
      return;
    }

    await sleep(1000);
  }

  throw new Error("Preview server did not become ready in time");
}

async function runProjectProvisioning(userId: string, projectId: string) {
  try {
    // 1. Generate starter files and persist them to S3 + PostgreSQL.
    await updateProvisioningStatus(
      projectId,
      "GENERATING_FILES",
      "Generating your React + Vite starter project...",
      {
        provisioningStartedAt: new Date(),
        provisioningCompletedAt: null,
        provisioningError: null,
      },
    );

    const scaffoldResult = await scaffoldViteReactProject({
      userId,
      projectId,
    });

    console.log(
      `[provisioning] Persisted ${scaffoldResult.files.length} starter files`,
    );

    // 2. Provision Kubernetes resources and restore workspace.
    await updateProvisioningStatus(
      projectId,
      "STARTING_CONTAINER",
      "Provisioning your Kubernetes project environment...",
    );

    const runtime = await provisionProjectRuntime(userId, projectId);

    console.log(`[provisioning] Kubernetes runtime ready: ${runtime.podName}`);

    // 3. Attach execution environment to the provisioned runtime.
    const environment = await executionManager.getOrCreate(projectId);

    if (!(await environment.isRunning())) {
      throw new Error("Kubernetes execution environment is not running");
    }

    // 4. Install project dependencies.
    await updateProvisioningStatus(
      projectId,
      "INSTALLING_DEPENDENCIES",
      "Installing project dependencies...",
    );

    const installProcess = await processManager.start(
      projectId,
      INSTALLCOMMAND,
    );

    await waitForManagedProcess(
      projectId,
      installProcess.id,
      INSTALL_TIMEOUT_MS,
    );

    // 5. Start the Vite development server.
    await updateProvisioningStatus(
      projectId,
      "STARTING_PREVIEW",
      "Starting your development server...",
    );

    const previewProcess = await processManager.start(
      projectId,
      PREVIEWCOMMAND,
    );

    // 6. Verify preview readiness.
    await updateProvisioningStatus(
      projectId,
      "CHECKING_PREVIEW",
      "Checking whether your application is responding...",
    );

    await waitForPreview(projectId, previewProcess.id, PREVIEW_TIMEOUT_MS);

    // 7. Mark project ready.
    await updateProvisioningStatus(
      projectId,
      "READY",
      "Your project is ready!",
      {
        provisioningCompletedAt: new Date(),
        provisioningError: null,
      },
    );

    console.log(`[provisioning] Project ${projectId} is READY`);

    await markInitialTaskReady(projectId);

    console.log(
      `[agent] Initial task for project ${projectId} is ready to run`,
    );
  } catch (error) {
    const message = getErrorMessage(error);

    console.error(`[provisioning] Project ${projectId} failed:`, error);

    try {
      await updateProvisioningStatus(
        projectId,
        "FAILED",
        "Project provisioning failed.",
        {
          provisioningError: message,
          provisioningCompletedAt: new Date(),
        },
      );

      await markInitialTaskFailed(projectId, message);
    } catch (updateError) {
      console.error(
        "[provisioning] Failed to persist failure status:",
        updateError,
      );
    }
  }
}

export async function startProjectProvisioning(
  userId: string,
  projectId: string,
): Promise<boolean> {
  if (provisioningProjects.has(projectId)) {
    return false;
  }

  provisioningProjects.add(projectId);

  try {
    const result = await db.project.updateMany({
      where: {
        id: projectId,
        userId,
      },
      data: {
        provisioningStatus: "CREATING",
        provisioningMessage: "Starting project provisioning...",
        provisioningError: null,
        provisioningStartedAt: new Date(),
        provisioningCompletedAt: null,
      },
    });

    if (result.count === 0) {
      throw new Error("Project not found");
    }

    // Run provisioning in the background.
    void runProjectProvisioning(userId, projectId).finally(() => {
      provisioningProjects.delete(projectId);
    });

    return true;
  } catch (error) {
    provisioningProjects.delete(projectId);
    throw error;
  }
}
