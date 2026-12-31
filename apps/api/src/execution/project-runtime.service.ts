import { db } from "@forge/db";

import { env } from "../config/env.js";
import { restoreProjectWorkspace } from "../sandbox/sandbox-workspace-bootstrap.service.js";
import { kubernetesRuntimeManager } from "./kubernetes-runtime-manager.instance.js";

export async function provisionProjectRuntime(
  userId: string,
  projectId: string,
) {
  const project = await db.project.findFirst({
    where: {
      id: projectId,
      userId,
    },
    select: {
      id: true,
      projectRuntime: true,
    },
  });

  if (!project) {
    throw new Error("Project not found");
  }

  if (env.EXECUTION_PROVIDER !== "kubernetes") {
    throw new Error(
      "Project runtime provisioning requires EXECUTION_PROVIDER=kubernetes",
    );
  }

  const existing = project.projectRuntime;

  // A later reconciliation step will verify that the Pod still exists
  // before reusing this record. For now, don't create a duplicate.
  if (existing?.status === "READY") {
    const resources = await kubernetesRuntimeManager.createRuntime({
      projectId,
      generation: existing.generation,
    });

    // Same Pod: runtime is healthy. Nothing to restore.
    if (existing.podUid === resources.podUid) {
      return existing;
    }

    // Different Pod UID: a replacement has been created.
    await db.projectRuntime.update({
      where: { projectId },
      data: {
        status: "POD_READY",
        namespace: resources.namespace,
        podName: resources.podName,
        podUid: resources.podUid,
        runtimeContainerName: resources.runtimeContainerName,
        sandboxAgentContainerName: resources.sandboxAgentContainerName,
        sandboxAgentServiceName: resources.sandboxAgentServiceName,
        sandboxAgentSecretName: resources.sandboxAgentSecretName,
        podReadyAt: new Date(),
        readyAt: null,
        lastError: null,
      },
    });

    await db.projectRuntime.update({
      where: { projectId },
      data: {
        status: "RESTORING",
      },
    });

    try {
      const restoreResult = await restoreProjectWorkspace(userId, projectId);

      const runtime = await db.projectRuntime.update({
        where: { projectId },
        data: {
          status: "READY",
          readyAt: new Date(),
          lastHeartbeatAt: new Date(),
          lastError: null,
        },
      });

      return {
        ...runtime,
        restoreResult,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);

      await db.projectRuntime.update({
        where: { projectId },
        data: {
          status: "FAILED",
          lastError: message.slice(0, 4000),
        },
      });

      throw error;
    }
  }

  if (
    existing &&
    ["CREATING", "POD_READY", "RESTORING"].includes(existing.status)
  ) {
    throw new Error(
      `Project runtime is already being provisioned (status: ${existing.status})`,
    );
  }

  const generation =
    existing?.status === "FAILED"
      ? existing.generation
      : (existing?.generation ?? 0) + 1;

  await db.projectRuntime.upsert({
    where: { projectId },
    create: {
      projectId,
      provider: "KUBERNETES",
      status: "CREATING",
      namespace: env.KUBERNETES_SANDBOX_NAMESPACE,
      generation,
      runtimeClassName: env.KUBERNETES_RUNTIME_CLASS,
      startedAt: new Date(),
    },
    update: {
      provider: "KUBERNETES",
      status: "CREATING",
      namespace: env.KUBERNETES_SANDBOX_NAMESPACE,
      generation,
      runtimeClassName: env.KUBERNETES_RUNTIME_CLASS,
      podName: null,
      podUid: null,
      runtimeContainerName: null,
      sandboxAgentContainerName: null,
      sandboxAgentServiceName: null,
      sandboxAgentSecretName: null,
      podReadyAt: null,
      readyAt: null,
      stoppedAt: null,
      lastError: null,
      startedAt: new Date(),
    },
  });

  try {
    const resources = await kubernetesRuntimeManager.createRuntime({
      projectId,
      generation,
    });

    await db.projectRuntime.update({
      where: { projectId },
      data: {
        status: "POD_READY",
        namespace: resources.namespace,
        podName: resources.podName,
        podUid: resources.podUid,
        runtimeContainerName: resources.runtimeContainerName,
        sandboxAgentContainerName: resources.sandboxAgentContainerName,
        sandboxAgentServiceName: resources.sandboxAgentServiceName,
        sandboxAgentSecretName: resources.sandboxAgentSecretName,
        podReadyAt: new Date(),
        lastError: null,
      },
    });

    await db.projectRuntime.update({
      where: { projectId },
      data: {
        status: "RESTORING",
      },
    });

    const restoreResult = await restoreProjectWorkspace(userId, projectId);

    const runtime = await db.projectRuntime.update({
      where: { projectId },
      data: {
        status: "READY",
        readyAt: new Date(),
        lastHeartbeatAt: new Date(),
        lastError: null,
      },
    });

    return {
      ...runtime,
      restoreResult,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);

    await db.projectRuntime.update({
      where: { projectId },
      data: {
        status: "FAILED",
        lastError: message.slice(0, 4000),
      },
    });

    throw error;
  }
}
