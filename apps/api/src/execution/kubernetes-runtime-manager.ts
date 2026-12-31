import * as k8s from "@kubernetes/client-node";
import { randomBytes } from "node:crypto";

interface CreateRuntimeInput {
  projectId: string;
  generation: number;
}

interface RuntimeResources {
  namespace: string;
  podName: string;
  podUid: string;
  runtimeContainerName: string;
  sandboxAgentContainerName: string;
  sandboxAgentServiceName: string;
  sandboxAgentSecretName: string;
  sandboxInternalSecret: string;
}

interface KubernetesRuntimeConfig {
  namespace: string;
  runtimeImage: string;
  sandboxAgentImage: string;
  runtimeClassName: string;
  nodeSelector: Record<string, string>;
  tolerationKey: string;
  startupTimeoutMs?: number;
}

const RUNTIME_CONTAINER = "runtime";
const SANDBOX_CONTAINER = "sandbox-agent";
const SANDBOX_PORT = 4003;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function resourceName(projectId: string, suffix: string): string {
  // Kubernetes DNS-label compatible name.
  const safeId = projectId
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);

  return `forge-${safeId}-${suffix}`;
}

export class KubernetesRuntimeManager {
  private readonly kubeConfig = new k8s.KubeConfig();
  private readonly coreApi: k8s.CoreV1Api;

  constructor(private readonly config: KubernetesRuntimeConfig) {
    if (process.env.KUBERNETES_SERVICE_HOST) {
      this.kubeConfig.loadFromCluster();
    } else {
      this.kubeConfig.loadFromDefault();
    }

    this.coreApi = this.kubeConfig.makeApiClient(k8s.CoreV1Api);
  }

  private getKubernetesStatusCode(error: unknown): number | undefined {
    if (!error || typeof error !== "object") {
      return undefined;
    }

    const err = error as {
      statusCode?: number;
      status?: number;
      code?: number;
      message?: string;
      body?: string | object;
      response?: {
        statusCode?: number;
        status?: number;
        body?: string | object;
      };
    };

    // Direct status properties
    const directStatus =
      err.statusCode ??
      err.status ??
      err.response?.statusCode ??
      err.response?.status;

    if (typeof directStatus === "number") {
      return directStatus;
    }

    // Some Kubernetes client errors expose the code in the response body.
    const body = err.body ?? err.response?.body;

    if (body) {
      try {
        const parsed = typeof body === "string" ? JSON.parse(body) : body;

        if (
          parsed &&
          typeof parsed === "object" &&
          typeof (parsed as { code?: unknown }).code === "number"
        ) {
          return (parsed as { code: number }).code;
        }
      } catch {
        // Ignore malformed response bodies.
      }
    }

    // Fallback for HttpError messages from the Kubernetes client.
    const match = err.message?.match(/HTTP-Code:\s*(\d+)/i);

    if (match) {
      return Number(match[1]);
    }

    return undefined;
  }

  private isAlreadyExists(error: unknown): boolean {
    return this.getKubernetesStatusCode(error) === 409;
  }

  private isNotFound(error: unknown): boolean {
    return this.getKubernetesStatusCode(error) === 404;
  }

  private async createOrReuseSecret(
    secretName: string,
    labels: Record<string, string>,
  ): Promise<string> {
    const generatedSecret = randomBytes(32).toString("hex");

    try {
      await this.coreApi.createNamespacedSecret({
        namespace: this.config.namespace,
        body: {
          apiVersion: "v1",
          kind: "Secret",
          metadata: { name: secretName, labels },
          type: "Opaque",
          stringData: {
            SANDBOX_INTERNAL_SECRET: generatedSecret,
          },
        },
      });

      return generatedSecret;
    } catch (error) {
      if (!this.isAlreadyExists(error)) throw error;
    }

    const existing = await this.coreApi.readNamespacedSecret({
      name: secretName,
      namespace: this.config.namespace,
    });

    if (
      existing.metadata?.labels?.["forge.dev/project-id"] !==
      labels["forge.dev/project-id"]
    ) {
      throw new Error(
        `Secret ${secretName} exists but belongs to another project`,
      );
    }

    const encoded = existing.data?.SANDBOX_INTERNAL_SECRET;

    if (!encoded) {
      throw new Error(
        `Existing Secret ${secretName} has no Sandbox credential`,
      );
    }

    const secret = Buffer.from(encoded, "base64").toString("utf8");

    if (!secret) {
      throw new Error(`Existing Secret ${secretName} has an empty credential`);
    }

    return secret;
  }

  private async createOrReusePod(
    podName: string,
    podBody: k8s.V1Pod,
    projectId: string,
  ): Promise<k8s.V1Pod> {
    try {
      await this.coreApi.createNamespacedPod({
        namespace: this.config.namespace,
        body: podBody,
      });
    } catch (error) {
      if (!this.isAlreadyExists(error)) {
        throw error;
      }
    }

    let pod = await this.coreApi.readNamespacedPod({
      name: podName,
      namespace: this.config.namespace,
    });

    if (pod.metadata?.labels?.["forge.dev/project-id"] !== projectId) {
      throw new Error(`Pod ${podName} exists but belongs to another project`);
    }

    const terminal =
      pod.status?.phase === "Failed" || pod.status?.phase === "Succeeded";

    if (terminal) {
      const oldPodUid = pod.metadata?.uid;

      try {
        await this.coreApi.deleteNamespacedPod({
          name: podName,
          namespace: this.config.namespace,
          ...(oldPodUid
            ? {
                body: {
                  preconditions: {
                    uid: oldPodUid,
                  },
                },
              }
            : {}),
        });
      } catch (error) {
        if (!this.isNotFound(error)) {
          throw error;
        }
      }

      await this.waitForPodDeletion(podName, oldPodUid);

      try {
        await this.coreApi.createNamespacedPod({
          namespace: this.config.namespace,
          body: podBody,
        });
      } catch (error) {
        if (!this.isAlreadyExists(error)) {
          throw error;
        }
      }

      pod = await this.coreApi.readNamespacedPod({
        name: podName,
        namespace: this.config.namespace,
      });

      if (pod.metadata?.labels?.["forge.dev/project-id"] !== projectId) {
        throw new Error(
          `Replacement Pod ${podName} belongs to another project`,
        );
      }

      if (pod.status?.phase === "Failed" || pod.status?.phase === "Succeeded") {
        throw new Error(
          `Replacement Pod ${podName} is already in a terminal state`,
        );
      }
    }

    return pod;
  }

  async createRuntime(input: CreateRuntimeInput): Promise<RuntimeResources> {
    const { projectId, generation } = input;

    const podName = resourceName(projectId, "runtime");
    const serviceName = resourceName(projectId, "sandbox");
    const secretName = resourceName(projectId, "secret");

    const labels = {
      "app.kubernetes.io/name": "forge-project-runtime",
      "forge.dev/project-id": projectId,
      "forge.dev/generation": String(generation),
    };

    const sandboxInternalSecret = await this.createOrReuseSecret(
      secretName,
      labels,
    );

    const podBody: k8s.V1Pod = {
      apiVersion: "v1",
      kind: "Pod",
      metadata: {
        name: podName,
        labels,
      },
      spec: {
        // runtimeClassName: this.config.runtimeClassName,

        // restartPolicy: "Always",

        // nodeSelector: this.config.nodeSelector,

        // tolerations: [
        //   {
        //     key: this.config.tolerationKey,
        //     operator: "Equal",
        //     value: "true",
        //     effect: "NoSchedule",
        //   },
        // ],

        ...(this.config.runtimeClassName
          ? { runtimeClassName: this.config.runtimeClassName }
          : {}),

        restartPolicy: "Always",

        ...(Object.keys(this.config.nodeSelector).length > 0
          ? { nodeSelector: this.config.nodeSelector }
          : {}),

        ...(this.config.tolerationKey
          ? {
              tolerations: [
                {
                  key: this.config.tolerationKey,
                  operator: "Equal" as const,
                  value: "true",
                  effect: "NoSchedule" as const,
                },
              ],
            }
          : {}),

        securityContext: {
          runAsNonRoot: true,
          runAsUser: 1000,
          runAsGroup: 1000,
          fsGroup: 1000,
          seccompProfile: {
            type: "RuntimeDefault",
          },
        },

        containers: [
          {
            name: RUNTIME_CONTAINER,
            image: this.config.runtimeImage,
            imagePullPolicy: "IfNotPresent",

            workingDir: "/workspace",

            command: ["sh", "-lc"],
            args: ["mkdir -p /workspace && exec sleep infinity"],

            ports: [
              {
                name: "preview",
                containerPort: 3000,
                protocol: "TCP",
              },
            ],

            resources: {
              requests: {
                cpu: "250m",
                memory: "512Mi",
              },
              limits: {
                cpu: "2",
                memory: "4Gi",
              },
            },

            securityContext: {
              allowPrivilegeEscalation: false,
              readOnlyRootFilesystem: false,
              capabilities: {
                drop: ["ALL"],
              },
            },

            volumeMounts: [
              {
                name: "workspace",
                mountPath: "/workspace",
              },
            ],
          },

          {
            name: SANDBOX_CONTAINER,
            image: this.config.sandboxAgentImage,
            imagePullPolicy: "IfNotPresent",

            ports: [
              {
                name: "sandbox-api",
                containerPort: SANDBOX_PORT,
                protocol: "TCP",
              },
            ],

            env: [
              {
                name: "PORT",
                value: String(SANDBOX_PORT),
              },
              {
                name: "SANDBOX_INTERNAL_SECRET",
                valueFrom: {
                  secretKeyRef: {
                    name: secretName,
                    key: "SANDBOX_INTERNAL_SECRET",
                  },
                },
              },
              {
                name: "WORKSPACE_ROOT",
                value: "/workspace",
              },
            ],

            resources: {
              requests: {
                cpu: "100m",
                memory: "128Mi",
              },
              limits: {
                cpu: "500m",
                memory: "512Mi",
              },
            },

            securityContext: {
              allowPrivilegeEscalation: false,
              readOnlyRootFilesystem: true,
              capabilities: {
                drop: ["ALL"],
              },
            },

            volumeMounts: [
              {
                name: "workspace",
                mountPath: "/workspace",
              },
            ],

            readinessProbe: {
              httpGet: {
                path: "/health",
                port: SANDBOX_PORT,
              },
              initialDelaySeconds: 2,
              periodSeconds: 5,
            },
          },
        ],

        volumes: [
          {
            name: "workspace",
            emptyDir: {
              sizeLimit: "10Gi",
            },
          },
        ],
      },
    };
    const pod = await this.createOrReusePod(podName, podBody, projectId);

    try {
      await this.coreApi.createNamespacedService({
        namespace: this.config.namespace,
        body: {
          apiVersion: "v1",
          kind: "Service",
          metadata: {
            name: serviceName,
            labels,
          },
          spec: {
            type: "ClusterIP",
            selector: {
              "app.kubernetes.io/name": "forge-project-runtime",
              "forge.dev/project-id": projectId,
            },
            ports: [
              {
                name: "sandbox-api",
                port: SANDBOX_PORT,
                targetPort: SANDBOX_PORT,
                protocol: "TCP",
              },
            ],
          },
        },
      });
    } catch (error) {
      if (!this.isAlreadyExists(error)) throw error;

      // Reuse the existing Service and reconcile its selector.
      const existingService = await this.coreApi.readNamespacedService({
        name: serviceName,
        namespace: this.config.namespace,
      });

      if (
        existingService.metadata?.labels?.["forge.dev/project-id"] !== projectId
      ) {
        throw new Error(
          `Service ${serviceName} exists but belongs to another project`,
        );
      }

      await this.coreApi.patchNamespacedService({
        name: serviceName,
        namespace: this.config.namespace,
        body: [
          {
            op: "add",
            path: "/spec/selector",
            value: {
              "app.kubernetes.io/name": "forge-project-runtime",
              "forge.dev/project-id": projectId,
            },
          },
        ],
      });
    }

    const readyPod = await this.waitForPodReady(podName);

    if (!readyPod.metadata?.uid) {
      throw new Error("Kubernetes Pod was created without a UID");
    }

    return {
      namespace: this.config.namespace,
      podName,
      podUid: readyPod.metadata.uid,
      runtimeContainerName: RUNTIME_CONTAINER,
      sandboxAgentContainerName: SANDBOX_CONTAINER,
      sandboxAgentServiceName: serviceName,
      sandboxAgentSecretName: secretName,
      sandboxInternalSecret,
    };
  }

  private async waitForPodReady(podName: string): Promise<k8s.V1Pod> {
    const timeout = this.config.startupTimeoutMs ?? 120_000;

    const deadline = Date.now() + timeout;

    while (Date.now() < deadline) {
      const pod = await this.coreApi.readNamespacedPod({
        name: podName,
        namespace: this.config.namespace,
      });

      if (pod.status?.phase === "Failed") {
        throw new Error(
          `Project Pod failed: ${pod.status.reason ?? "Unknown reason"}`,
        );
      }

      const statuses = pod.status?.containerStatuses ?? [];

      const runtimeReady = statuses.some(
        (item) => item.name === RUNTIME_CONTAINER && item.ready,
      );

      const sandboxReady = statuses.some(
        (item) => item.name === SANDBOX_CONTAINER && item.ready,
      );

      if (pod.status?.phase === "Running" && runtimeReady && sandboxReady) {
        return pod;
      }

      if (pod.status?.phase === "Failed" || pod.status?.phase === "Succeeded") {
        throw new Error(
          `Project Pod entered terminal state: ${
            pod.status.reason ?? pod.status.phase
          }`,
        );
      }

      await sleep(2_000);
    }

    throw new Error(`Timed out waiting for Pod ${podName} to become ready`);
  }

  private async waitForPodDeletion(
    podName: string,
    oldPodUid?: string,
  ): Promise<void> {
    const deadline = Date.now() + 30_000;

    while (Date.now() < deadline) {
      try {
        const pod = await this.coreApi.readNamespacedPod({
          name: podName,
          namespace: this.config.namespace,
        });

        // A different UID means a replacement already exists.
        if (oldPodUid && pod.metadata?.uid !== oldPodUid) {
          return;
        }
      } catch (error) {
        if (this.isNotFound(error)) {
          return;
        }

        throw error;
      }

      await sleep(500);
    }

    throw new Error(`Timed out waiting for Pod ${podName} deletion`);
  }

  async deletePod(name: string): Promise<void> {
    await this.coreApi.deleteNamespacedPod({
      name,
      namespace: this.config.namespace,
    });
  }

  async deleteService(name: string): Promise<void> {
    await this.coreApi.deleteNamespacedService({
      name,
      namespace: this.config.namespace,
    });
  }

  async deleteSecret(name: string): Promise<void> {
    await this.coreApi.deleteNamespacedSecret({
      name,
      namespace: this.config.namespace,
    });
  }
}
