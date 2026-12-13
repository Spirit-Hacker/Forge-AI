import { DockerExecutionEnvironment } from "./docker-execution-environment.js";
import { KubernetesExecutionEnvironment } from "./kubernetes-execution-environment.js";

import type { ExecutionEnvironment } from "./execution-environment.js";

export interface ExecutionEnvironmentOptions {
  projectId: string;
  workspacePath: string;
}

export type ExecutionProvider = "docker" | "kubernetes";

export function createExecutionEnvironment(
  options: ExecutionEnvironmentOptions,
): ExecutionEnvironment {
  const provider = process.env.EXECUTION_PROVIDER ?? "docker";

  switch (provider) {
    case "docker":
      return new DockerExecutionEnvironment(options);

    case "kubernetes":
      return new KubernetesExecutionEnvironment(options);

    default:
      throw new Error(`Unsupported EXECUTION_PROVIDER: ${provider}`);
  }
}
