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

export interface ProcessStream {
  kill(): void;
}

export interface ExecutionEnvironment {
  start(): Promise<void>;

  exec(command: string, cwd?: string): Promise<ExecResult>;

  execStream(options: {
    command: string;
    cwd?: string;
    onStdout: (data: string) => void;
    onStderr: (data: string) => void;
    onExit: (exitCode: number) => void;
  }): Promise<ProcessStream>;

  openTerminal(options: {
    cwd: string;
    cols: number;
    rows: number;
    onData: (data: string) => void;
    onExit: (exitCode: number) => void;
  }): Promise<{
    write(data: string): void;
    resize(cols: number, rows: number): void;
    kill(): void;
  }>;

  kill(): Promise<void>;

  isRunning(): Promise<boolean>;

  getContainerId(): string | null;

  getRuntimeIdentity(): RuntimeIdentity | null;
}
