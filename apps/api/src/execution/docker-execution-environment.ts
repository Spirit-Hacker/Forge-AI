import { spawn, type ChildProcess } from "node:child_process";
import pty from "node-pty";

import type {
  ExecResult,
  ExecutionEnvironment,
  ProcessStream,
  RuntimeIdentity,
} from "./execution-environment.js";

interface DockerExecutionEnvironmentOptions {
  projectId: string;
  workspacePath: string;
}

interface DockerResult {
  stdout: string;
  stderr: string;
  exitCode: number;
}

function dockerCommand(): string {
  return process.platform === "win32" ? "docker.exe" : "docker";
}

function runDocker(args: string[]): Promise<DockerResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(dockerCommand(), args, {
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";

    child.stdout?.on("data", (data: Buffer) => {
      stdout += data.toString();
    });

    child.stderr?.on("data", (data: Buffer) => {
      stderr += data.toString();
    });

    child.once("error", reject);

    child.once("close", (code) => {
      resolve({
        stdout,
        stderr,
        exitCode: code ?? 1,
      });
    });
  });
}

function commandArgs(
  containerId: string,
  command: string,
  cwd = "/workspace",
): string[] {
  // Pass cwd and command as positional arguments rather than interpolating
  // them into a shell script.
  const script = 'cd "$1" && exec sh -lc "$2"';

  return [
    "exec",
    containerId,
    "sh",
    "-lc",
    script,
    "forge-command",
    cwd,
    command,
  ];
}

export class DockerExecutionEnvironment implements ExecutionEnvironment {
  private readonly projectId: string;
  private readonly workspacePath: string;
  private readonly containerName: string;

  private containerId: string | null = null;

  constructor(options: DockerExecutionEnvironmentOptions) {
    this.projectId = options.projectId;
    this.workspacePath = options.workspacePath;
    this.containerName = `forge-project-${this.projectId}`;
  }

  private async ensurePreviewNetwork(containerId: string): Promise<void> {
    const result = await runDocker([
      "inspect",
      "-f",
      "{{json .NetworkSettings.Networks}}",
      containerId,
    ]);

    if (result.exitCode !== 0) {
      throw new Error(`Failed to inspect container network: ${result.stderr}`);
    }

    const networks = JSON.parse(result.stdout.trim()) as Record<
      string,
      unknown
    >;

    if (networks["forge-preview"]) {
      return;
    }

    const connectResult = await runDocker([
      "network",
      "connect",
      "forge-preview",
      containerId,
    ]);

    if (connectResult.exitCode !== 0) {
      throw new Error(
        `Failed to connect container to forge-preview: ${connectResult.stderr}`,
      );
    }
  }

  async start(): Promise<void> {
    const existing = await runDocker([
      "ps",
      "-aq",
      "--filter",
      `name=^${this.containerName}$`,
    ]);

    const existingId = existing.stdout.trim();

    if (existingId) {
      const running = await runDocker([
        "inspect",
        "-f",
        "{{.State.Running}}",
        existingId,
      ]);

      if (running.stdout.trim() === "true") {
        await this.ensurePreviewNetwork(existingId);
        this.containerId = existingId;
        return;
      }

      await runDocker(["rm", "-f", this.containerName]);
    }

    const result = await runDocker([
      "run",
      "-d",
      "--name",
      this.containerName,
      "--network",
      "forge-preview",
      "--workdir",
      "/workspace",
      "--memory",
      "1g",
      "--cpus",
      "1",
      "--mount",
      `type=bind,source=${this.workspacePath},target=/workspace`,
      "node:22-bookworm",
      "sleep",
      "infinity",
    ]);

    if (result.exitCode !== 0) {
      throw new Error(`Failed to start Docker container: ${result.stderr}`);
    }

    this.containerId = result.stdout.trim();

    if (!this.containerId) {
      throw new Error("Docker did not return a container ID");
    }
  }

  async exec(command: string, cwd = "/workspace"): Promise<ExecResult> {
    if (!this.containerId) {
      throw new Error("Execution environment is not started");
    }

    return runDocker(commandArgs(this.containerId, command, cwd));
  }

  async execStream(options: {
    command: string;
    cwd?: string;
    onStdout: (data: string) => void;
    onStderr: (data: string) => void;
    onExit: (exitCode: number) => void;
  }): Promise<ProcessStream> {
    if (!this.containerId) {
      throw new Error("Execution environment is not started");
    }

    const child: ChildProcess = spawn(
      dockerCommand(),
      commandArgs(
        this.containerId,
        options.command,
        options.cwd ?? "/workspace",
      ),
      {
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
      },
    );

    child.stdout?.on("data", (data: Buffer) => {
      options.onStdout(data.toString());
    });

    child.stderr?.on("data", (data: Buffer) => {
      options.onStderr(data.toString());
    });

    child.once("error", (error) => {
      options.onStderr(`Execution launcher error: ${error.message}`);
      options.onExit(1);
    });

    child.once("close", (code) => {
      options.onExit(code ?? 1);
    });

    return {
      kill() {
        child.kill();
      },
    };
  }

  async openTerminal(options: {
    cwd: string;
    cols: number;
    rows: number;
    onData: (data: string) => void;
    onExit: (exitCode: number) => void;
  }) {
    if (!this.containerId) {
      throw new Error("Execution environment is not started");
    }

    const terminal = pty.spawn(
      dockerCommand(),
      ["exec", "-it", "--workdir", options.cwd, this.containerId, "bash", "-l"],
      {
        name: "xterm-256color",
        cols: options.cols,
        rows: options.rows,
        cwd: this.workspacePath,
        env: {
          ...process.env,
          TERM: "xterm-256color",
        },
      },
    );

    terminal.onData(options.onData);
    terminal.onExit(({ exitCode }) => options.onExit(exitCode));

    return {
      write(data: string) {
        terminal.write(data);
      },
      resize(cols: number, rows: number) {
        terminal.resize(cols, rows);
      },
      kill() {
        terminal.kill();
      },
    };
  }

  async isRunning(): Promise<boolean> {
    if (!this.containerId) {
      return false;
    }

    const result = await runDocker([
      "inspect",
      "-f",
      "{{.State.Running}}",
      this.containerId,
    ]);

    return result.exitCode === 0 && result.stdout.trim() === "true";
  }

  async kill(): Promise<void> {
    if (!this.containerId) {
      return;
    }

    await runDocker(["rm", "-f", this.containerId]);
    this.containerId = null;
  }

  getContainerId(): string | null {
    return this.containerId;
  }

  getRuntimeIdentity(): RuntimeIdentity | null {
    if (!this.containerId) {
      return null;
    }

    return {
      provider: "docker",
      id: this.containerId,
      containerName: this.containerName,
    };
  }
}
