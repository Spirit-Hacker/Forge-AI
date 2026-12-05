export interface ExecResult {
  stdout: string;
  stderr: string;
  exitCode: number;
}

export interface RuntimeIdentity {
  provider: "docker" | "kubernetes";
  id: string;
  namespace?: string;
  podName?: string;
  containerName?: string;
}

export interface ExecutionEnvironment {
  start(): Promise<void>;

  exec(command: string): Promise<ExecResult>;

  kill(): Promise<void>;

  isRunning(): Promise<boolean>;

  getContainerId(): string | null;

  getRuntimeIdentity(): RuntimeIdentity | null;
}
