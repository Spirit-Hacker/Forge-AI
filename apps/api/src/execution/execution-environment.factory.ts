import { DockerExecutionEnvironment } from "./docker-execution-environment.js";
import type { ExecutionEnvironment } from "./execution-environment.js";

export interface ExecutionEnvironmentOptions {
  projectId: string;
  workspacePath: string;
}

export type ExecutionProvider = "docker" | "kubernetes";

export function createExecutionEnvironment(
  options: ExecutionEnvironmentOptions,
): ExecutionEnvironment {
  const provider = (process.env.EXECUTION_PROVIDER ??
    "docker") as ExecutionProvider;

  switch (provider) {
    case "docker":
      return new DockerExecutionEnvironment(options);

    case "kubernetes":
      throw new Error(
        "Kubernetes execution provider has not been implemented yet.",
      );

    default:
      throw new Error(`Unsupported execution provider: ${provider}`);
  }
}
