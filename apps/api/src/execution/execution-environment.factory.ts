import { db } from "@forge/db";

import { KubernetesExecutionEnvironment } from "./kubernetes-execution-environment.js";
import type { ExecutionEnvironment } from "./execution-environment.js";

export interface ExecutionEnvironmentOptions {
  projectId: string;
}

export async function createExecutionEnvironment({
  projectId,
}: ExecutionEnvironmentOptions): Promise<ExecutionEnvironment> {
  const runtime = await db.projectRuntime.findUnique({
    where: {
      projectId,
    },
  });

  if (!runtime) {
    throw new Error(
      `Kubernetes runtime has not been provisioned for project ${projectId}`,
    );
  }

  if (runtime.provider !== "KUBERNETES") {
    throw new Error(`Unsupported runtime provider: ${runtime.provider}`);
  }

  if (runtime.status !== "READY") {
    throw new Error(
      `Kubernetes runtime is not ready. Current status: ${runtime.status}`,
    );
  }

  if (!runtime.namespace || !runtime.podName || !runtime.runtimeContainerName) {
    throw new Error(
      `Kubernetes runtime configuration is incomplete for project ${projectId}`,
    );
  }

  return new KubernetesExecutionEnvironment({
    namespace: runtime.namespace,
    podName: runtime.podName,
    runtimeContainerName: runtime.runtimeContainerName,
  });
}
