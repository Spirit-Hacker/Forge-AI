import * as k8s from "@kubernetes/client-node";
import WebSocket from "isomorphic-ws";

import type {
  ExecResult,
  ExecutionEnvironment,
  ProcessStream,
  RuntimeIdentity,
} from "./execution-environment.js";

interface KubernetesRuntimeConfig {
  namespace: string;
  podName: string;
  runtimeContainerName: string;
}

interface ExecOptions {
  command: string;
  cwd?: string;
  onStdout: (chunk: string) => void;
  onStderr: (chunk: string) => void;
  onExit: (code: number) => void;
}

interface TerminalOptions {
  cwd?: string;
  cols: number;
  rows: number;
  onData: (data: string) => void;
  onExit: (code: number) => void;
}

const DEFAULT_CWD = "/workspace";

function shellCommand(command: string, cwd: string): string[] {
  return ["sh", "-lc", `cd "$1" && exec sh -lc "$2"`, "forge", cwd, command];
}

function decodeMessage(data: unknown): Buffer {
  if (Buffer.isBuffer(data)) return data;
  if (data instanceof ArrayBuffer) return Buffer.from(data);
  if (ArrayBuffer.isView(data)) {
    return Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  }
  if (typeof data === "string") return Buffer.from(data);
  return Buffer.from([]);
}

/**
 * Kubernetes exec uses multiplexed channels:
 * 0 = stdin, 1 = stdout, 2 = stderr, 3 = status, 4 = terminal resize.
 *
 * Each non-TTY message starts with a one-byte channel identifier.
 */
function readChannel(
  data: unknown,
): { channel: number; payload: Buffer } | null {
  const buffer = decodeMessage(data);

  if (buffer.length < 1) return null;

  return {
    channel: buffer[0]!,
    payload: buffer.subarray(1),
  };
}

function parseExitCode(payload: Buffer): number {
  try {
    const status = JSON.parse(payload.toString("utf8")) as {
      status?: string;
      details?: {
        causes?: Array<{
          reason?: string;
          message?: string;
        }>;
      };
    };

    const cause = status.details?.causes?.find(
      (item) => item.reason === "ExitCode",
    );

    if (cause?.message) {
      const code = Number(cause.message);
      if (Number.isInteger(code)) return code;
    }

    return status.status === "Success" ? 0 : 1;
  } catch {
    return 1;
  }
}

export class KubernetesExecutionEnvironment implements ExecutionEnvironment {
  private readonly kubeConfig: k8s.KubeConfig;
  private readonly execClient: k8s.Exec;

  private socket: WebSocket | null = null;
  private running = false;

  constructor(private readonly config: KubernetesRuntimeConfig) {
    this.kubeConfig = new k8s.KubeConfig();

    // Uses the in-cluster service account in EKS.
    // For local development, KubeConfig loads ~/.kube/config.
    if (process.env.KUBERNETES_SERVICE_HOST) {
      this.kubeConfig.loadFromCluster();
    } else {
      this.kubeConfig.loadFromDefault();
    }

    this.execClient = new k8s.Exec(this.kubeConfig);
  }

  async start(): Promise<void> {
    // This provider attaches to a Pod created by the runtime manager.
    // Pod provisioning is deliberately not handled here.
    const api = this.kubeConfig.makeApiClient(k8s.CoreV1Api);

    const response = await api.readNamespacedPod({
      name: this.config.podName,
      namespace: this.config.namespace,
    });

    const pod = response;

    if (pod.status?.phase !== "Running") {
      throw new Error(
        `Project Pod ${this.config.podName} is not running. Current phase: ${
          pod.status?.phase ?? "Unknown"
        }`,
      );
    }

    const runtimeContainer = pod.status.containerStatuses?.find(
      (container) => container.name === this.config.runtimeContainerName,
    );

    if (!runtimeContainer?.ready) {
      throw new Error(
        `Runtime container ${this.config.runtimeContainerName} is not ready`,
      );
    }

    this.running = true;
  }

  async exec(command: string, cwd = DEFAULT_CWD): Promise<ExecResult> {
    let stdout = "";
    let stderr = "";

    return new Promise<ExecResult>((resolve, reject) => {
      let settled = false;

      const finish = (exitCode: number) => {
        if (settled) return;
        settled = true;

        resolve({
          stdout,
          stderr,
          exitCode,
        });
      };

      const timeout = setTimeout(() => {
        if (settled) return;
        settled = true;
        reject(new Error("Kubernetes command timed out"));
      }, 120_000);

      void this.execClient
        .exec(
          this.config.namespace,
          this.config.podName,
          this.config.runtimeContainerName,
          shellCommand(command, cwd),
          (stream) => {
            stream.on("data", (data: unknown) => {
              const frame = readChannel(data);
              if (!frame) return;

              if (frame.channel === 1) {
                stdout += frame.payload.toString("utf8");
              } else if (frame.channel === 2) {
                stderr += frame.payload.toString("utf8");
              } else if (frame.channel === 3) {
                clearTimeout(timeout);
                finish(parseExitCode(frame.payload));
              }
            });

            stream.on("error", (error: Error) => {
              clearTimeout(timeout);
              if (settled) return;
              settled = true;
              reject(error);
            });

            stream.on("close", () => {
              clearTimeout(timeout);
              finish(0);
            });
          },
          false,
        )
        .catch((error: unknown) => {
          clearTimeout(timeout);
          if (settled) return;
          settled = true;
          reject(error);
        });
    });
  }

  execStream(options: ExecOptions): ProcessStream {
    let closed = false;
    let socket: WebSocket | null = null;

    const close = () => {
      if (closed) return;
      closed = true;

      if (socket?.readyState === WebSocket.OPEN) {
        socket.close();
      }
    };

    void this.execClient
      .exec(
        this.config.namespace,
        this.config.podName,
        this.config.runtimeContainerName,
        shellCommand(options.command, options.cwd ?? DEFAULT_CWD),
        (stream) => {
          socket = stream;
          this.socket = stream;

          stream.on("data", (data: unknown) => {
            const frame = readChannel(data);
            if (!frame) return;

            if (frame.channel === 1) {
              options.onStdout(frame.payload.toString("utf8"));
            } else if (frame.channel === 2) {
              options.onStderr(frame.payload.toString("utf8"));
            } else if (frame.channel === 3) {
              const code = parseExitCode(frame.payload);
              options.onExit(code);
              close();
            }
          });

          stream.on("error", () => {
            if (!closed) {
              closed = true;
              options.onExit(1);
            }
          });

          stream.on("close", () => {
            if (!closed) {
              closed = true;
              options.onExit(0);
            }
          });
        },
        false,
      )
      .catch(() => {
        if (!closed) {
          closed = true;
          options.onExit(1);
        }
      });

    return {
      kill: close,
    };
  }

  openTerminal(options: TerminalOptions): ProcessStream & {
    write(data: string): void;
    resize(cols: number, rows: number): void;
  } {
    let closed = false;
    let socket: WebSocket | null = null;

    const send = (data: Buffer) => {
      if (socket?.readyState === WebSocket.OPEN) {
        socket.send(data);
      }
    };

    const close = () => {
      if (closed) return;
      closed = true;

      if (socket?.readyState === WebSocket.OPEN) {
        socket.close();
      }
    };

    void this.execClient
      .exec(
        this.config.namespace,
        this.config.podName,
        this.config.runtimeContainerName,
        shellCommand("exec sh -l", options.cwd ?? DEFAULT_CWD),
        (stream) => {
          socket = stream;
          this.socket = stream;

          stream.on("data", (data: unknown) => {
            const frame = readChannel(data);
            if (!frame) return;

            // With TTY enabled, output is a single terminal stream.
            if (frame.channel === 1 || frame.channel === 0) {
              options.onData(frame.payload.toString("utf8"));
            }
          });

          stream.on("error", () => {
            if (!closed) {
              closed = true;
              options.onExit(1);
            }
          });

          stream.on("close", () => {
            if (!closed) {
              closed = true;
              options.onExit(0);
            }
          });
        },
        true,
      )
      .catch(() => {
        if (!closed) {
          closed = true;
          options.onExit(1);
        }
      });

    return {
      write: (data: string) => {
        // Kubernetes stdin channel is 0.
        send(Buffer.concat([Buffer.from([0]), Buffer.from(data)]));
      },

      resize: (cols: number, rows: number) => {
        // Kubernetes terminal resize channel is 4.
        const payload = Buffer.from(
          JSON.stringify({ Width: cols, Height: rows }),
        );

        send(Buffer.concat([Buffer.from([4]), payload]));
      },

      kill: close,
    };
  }

  async kill(): Promise<void> {
    // Important: do not delete the Pod here.
    // The runtime manager must flush workspace changes to S3
    // before stopping or deleting a project Pod.
    this.socket?.close();
    this.socket = null;
    this.running = false;
  }

  async isRunning(): Promise<boolean> {
    if (!this.running) return false;

    try {
      const api = this.kubeConfig.makeApiClient(k8s.CoreV1Api);

      const pod = await api.readNamespacedPod({
        name: this.config.podName,
        namespace: this.config.namespace,
      });

      return pod.status?.phase === "Running";
    } catch {
      return false;
    }
  }

  getContainerId(): string | null {
    // Kubernetes container IDs are not Docker container IDs.
    return null;
  }

  getRuntimeIdentity(): RuntimeIdentity {
    return {
      provider: "kubernetes",
      id: this.config.podName,
      namespace: this.config.namespace,
      podName: this.config.podName,
      containerName: this.config.runtimeContainerName,
    };
  }
}
