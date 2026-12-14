import crypto from "node:crypto";

import { executionManager } from "./execution-manager.js";
import type { ProcessStream } from "./execution-environment.js";

export type ManagedProcessStatus =
  | "running"
  | "stopping"
  | "stopped"
  | "exited"
  | "failed";

interface ManagedProcess {
  id: string;
  projectId: string;
  command: string;
  pid: number | null;
  pidFile: string;
  status: ManagedProcessStatus;
  stdout: string;
  stderr: string;
  exitCode: number | null;
  startedAt: Date;
  finishedAt: Date | null;
  stream: ProcessStream | null;
}

export interface ManagedProcessInfo {
  id: string;
  projectId: string;
  command: string;
  pid: number | null;
  status: ManagedProcessStatus;
  stdout: string;
  stderr: string;
  exitCode: number | null;
  startedAt: Date;
  finishedAt: Date | null;
}

const MAX_OUTPUT_LENGTH = 100_000;

function appendOutput(current: string, chunk: string): string {
  return (current + chunk).slice(-MAX_OUTPUT_LENGTH);
}

class ProcessManager {
  private readonly processes = new Map<string, ManagedProcess>();

  async start(projectId: string, command: string): Promise<ManagedProcessInfo> {
    const environment = executionManager.get(projectId);

    if (!environment || !(await environment.isRunning())) {
      throw new Error("Execution environment is not running");
    }

    const id = crypto.randomUUID();
    const pidFile = `/tmp/forge-process-${id}.pid`;

    const script = [
      "set -eu",
      'pidfile="$1"',
      'command="$2"',
      'setsid sh -c \'echo $$ > "$1"; exec sh -lc "$2"\' forge-child "$pidfile" "$command" &',
      "child=$!",
      'wait "$child"',
    ].join("\n");

    const managed: ManagedProcess = {
      id,
      projectId,
      command,
      pid: null,
      pidFile,
      status: "running",
      stdout: "",
      stderr: "",
      exitCode: null,
      startedAt: new Date(),
      finishedAt: null,
      stream: null,
    };

    this.processes.set(id, managed);

    try {
      managed.stream = await environment.execStream({
        command: `sh -c ${shellQuote(script)} forge-process ${shellQuote(pidFile)} ${shellQuote(command)}`,
        cwd: "/workspace",

        onStdout: (data) => {
          managed.stdout = appendOutput(managed.stdout, data);
        },

        onStderr: (data) => {
          managed.stderr = appendOutput(managed.stderr, data);
        },

        onExit: (exitCode) => {
          managed.exitCode = exitCode;
          managed.finishedAt = new Date();
          managed.stream = null;

          if (managed.status === "stopping" || managed.status === "stopped") {
            managed.status = "stopped";
          } else if (exitCode === 0) {
            managed.status = "exited";
          } else {
            managed.status = "failed";
          }
        },
      });

      return this.toInfo(managed);
    } catch (error) {
      managed.status = "failed";
      managed.finishedAt = new Date();
      managed.stderr = appendOutput(
        managed.stderr,
        error instanceof Error ? error.message : String(error),
      );

      throw error;
    }
  }

  async stop(projectId: string, processId: string): Promise<boolean> {
    const managed = this.processes.get(processId);

    if (!managed || managed.projectId !== projectId) {
      return false;
    }

    if (
      managed.status === "stopped" ||
      managed.status === "exited" ||
      managed.status === "failed"
    ) {
      return false;
    }

    const environment = executionManager.get(projectId);

    if (!environment || !(await environment.isRunning())) {
      managed.status = "failed";
      managed.finishedAt = new Date();
      managed.stderr = appendOutput(
        managed.stderr,
        "\nRuntime is no longer running.",
      );
      return false;
    }

    managed.status = "stopping";

    const script = [
      "set -eu",
      'pidfile="$1"',
      'if [ ! -f "$pidfile" ]; then',
      '  echo "PID file not found: $pidfile" >&2',
      "  exit 1",
      "fi",
      'pgid=$(cat "$pidfile")',
      'case "$pgid" in ""|*[!0-9]*) echo "Invalid process-group ID" >&2; exit 1;; esac',
      'kill -TERM "-$pgid" 2>/dev/null || true',
      "i=0",
      'while [ "$i" -lt 15 ]; do',
      "  alive=$(ps -eo pgid=,stat= | awk -v g=\"$pgid\" '$1 == g && $2 !~ /^Z/ { found=1 } END { print found+0 }')",
      '  [ "$alive" = "0" ] && break',
      "  sleep 0.1",
      "  i=$((i + 1))",
      "done",
      "alive=$(ps -eo pgid=,stat= | awk -v g=\"$pgid\" '$1 == g && $2 !~ /^Z/ { found=1 } END { print found+0 }')",
      'if [ "$alive" != "0" ]; then',
      '  kill -KILL "-$pgid" 2>/dev/null || true',
      "  sleep 0.2",
      "  alive=$(ps -eo pgid=,stat= | awk -v g=\"$pgid\" '$1 == g && $2 !~ /^Z/ { found=1 } END { print found+0 }')",
      "fi",
      'if [ "$alive" != "0" ]; then',
      '  echo "Live processes remain in process group $pgid" >&2',
      "  exit 1",
      "fi",
      'rm -f "$pidfile"',
    ].join("\n");

    try {
      const result = await environment.exec(
        `sh -c ${shellQuote(script)} forge-stop ${shellQuote(managed.pidFile)}`,
      );

      if (result.exitCode !== 0) {
        throw new Error(result.stderr || "Failed to stop the process group");
      }

      // Stop the API-side streaming connection after the remote process
      // group has been terminated.
      managed.stream?.kill();
      managed.stream = null;

      managed.status = "stopped";
      managed.finishedAt = new Date();
      managed.exitCode = 0;

      return true;
    } catch (error) {
      managed.status = "failed";
      managed.finishedAt = new Date();
      managed.stderr = appendOutput(
        managed.stderr,
        `\nStop error: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );

      throw error;
    }
  }

  getProjectProcesses(projectId: string): ManagedProcessInfo[] {
    return [...this.processes.values()]
      .filter((item) => item.projectId === projectId)
      .map((item) => this.toInfo(item));
  }

  get(projectId: string, processId: string): ManagedProcessInfo | undefined {
    const managed = this.processes.get(processId);

    if (!managed || managed.projectId !== projectId) {
      return undefined;
    }

    return this.toInfo(managed);
  }

  private toInfo(item: ManagedProcess): ManagedProcessInfo {
    return {
      id: item.id,
      projectId: item.projectId,
      command: item.command,
      pid: item.pid,
      status: item.status,
      stdout: item.stdout,
      stderr: item.stderr,
      exitCode: item.exitCode,
      startedAt: item.startedAt,
      finishedAt: item.finishedAt,
    };
  }
}

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, "'\\''")}'`;
}

export const processManager = new ProcessManager();
