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

    const sandboxInternalSecret = randomBytes(32).toString("hex");

    let podCreated = false;
    let serviceCreated = false;
    let secretCreated = false;

    try {
      await this.coreApi.createNamespacedSecret({
        namespace: this.config.namespace,
        body: {
          apiVersion: "v1",
          kind: "Secret",
          metadata: {
            name: secretName,
            labels,
          },
          type: "Opaque",
          stringData: {
            SANDBOX_INTERNAL_SECRET: sandboxInternalSecret,
          },
        },
      });

      secretCreated = true;

      await this.coreApi.createNamespacedPod({
        namespace: this.config.namespace,
        body: {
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
        },
      });

      podCreated = true;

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
            selector: labels,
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

      serviceCreated = true;

      const pod = await this.waitForPodReady(podName);

      if (!pod.metadata?.uid) {
        throw new Error("Kubernetes Pod was created without a UID");
      }

      return {
        namespace: this.config.namespace,
        podName,
        podUid: pod.metadata.uid,
        runtimeContainerName: RUNTIME_CONTAINER,
        sandboxAgentContainerName: SANDBOX_CONTAINER,
        sandboxAgentServiceName: serviceName,
        sandboxAgentSecretName: secretName,
        sandboxInternalSecret,
      };
    } catch (error) {
      // Roll back partially created resources.
      if (serviceCreated) {
        await this.deleteService(serviceName).catch(() => undefined);
      }

      if (podCreated) {
        await this.deletePod(podName).catch(() => undefined);
      }

      if (secretCreated) {
        await this.deleteSecret(secretName).catch(() => undefined);
      }

      throw error;
    }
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

      await sleep(2_000);
    }

    throw new Error(`Timed out waiting for Pod ${podName} to become ready`);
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
