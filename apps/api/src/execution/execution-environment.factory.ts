import { DockerExecutionEnvironment } from "./docker-execution-environment.js";
import { KubernetesExecutionEnvironment } from "./kubernetes-execution-environment.js";

import type { ExecutionEnvironment } from "./execution-environment.js";
import { db } from "@forge/db";

export interface ExecutionEnvironmentOptions {
  projectId: string;
  workspacePath: string;
}

export type ExecutionProvider = "docker" | "kubernetes";

export async function createExecutionEnvironment(
  options: ExecutionEnvironmentOptions,
): ExecutionEnvironment {
  const provider = process.env.EXECUTION_PROVIDER ?? "docker";

  switch (provider) {
    case "docker":
      return new DockerExecutionEnvironment(options);

    case "kubernetes":
      const runtime = await db.projectRuntime.findUnique({
        where: {
          projectId: options.projectId,
        },
      });

      if (!runtime) {
        throw new Error(
          `Kubernetes runtime has not been provisioned for project ${options.projectId}`,
        );
      }

      if (runtime.status !== "READY") {
        throw new Error(
          `Kubernetes runtime is not ready. Current status: ${runtime.status}`,
        );
      }

      if (
        !runtime.namespace ||
        !runtime.podName ||
        !runtime.runtimeContainerName
      ) {
        throw new Error(
          `Kubernetes runtime configuration is incomplete for project ${options.projectId}`,
        );
      }

      return new KubernetesExecutionEnvironment({
        namespace: runtime.namespace,
        podName: runtime.podName,
        runtimeContainerName: runtime.runtimeContainerName,
      });

    default:
      throw new Error(`Unsupported EXECUTION_PROVIDER: ${provider}`);
  }
}
