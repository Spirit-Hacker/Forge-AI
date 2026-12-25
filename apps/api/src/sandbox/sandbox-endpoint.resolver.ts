import * as k8s from "@kubernetes/client-node";

import { db } from "@forge/db";
import { env } from "../config/env.js";

export interface SandboxEndpoint {
  baseUrl: string;
  internalSecret: string;
}

export interface SandboxEndpointResolver {
  resolve(projectId: string): Promise<SandboxEndpoint>;
}

class LocalSandboxEndpointResolver implements SandboxEndpointResolver {
  async resolve(): Promise<SandboxEndpoint> {
    return {
      baseUrl: env.SANDBOX_BASE_URL.replace(/\/+$/, ""),
      internalSecret: env.SANDBOX_INTERNAL_SECRET,
    };
  }
}

class KubernetesSandboxEndpointResolver implements SandboxEndpointResolver {
  private readonly kubeConfig = new k8s.KubeConfig();
  private readonly coreApi: k8s.CoreV1Api;

  constructor() {
    if (process.env.KUBERNETES_SERVICE_HOST) {
      this.kubeConfig.loadFromCluster();
    } else {
      this.kubeConfig.loadFromDefault();
    }

    this.coreApi = this.kubeConfig.makeApiClient(k8s.CoreV1Api);
  }

  async resolve(projectId: string): Promise<SandboxEndpoint> {
    const runtime = await db.projectRuntime.findUnique({
      where: { projectId },
      select: {
        status: true,
        namespace: true,
        sandboxAgentServiceName: true,
        sandboxAgentSecretName: true,
      },
    });

    if (
      !runtime ||
      !["POD_READY", "RESTORING", "READY"].includes(runtime.status)
    ) {
      throw new Error(
        `Sandbox runtime is not available for project ${projectId}`,
      );
    }

    const { namespace, sandboxAgentServiceName, sandboxAgentSecretName } =
      runtime;

    if (!namespace || !sandboxAgentServiceName || !sandboxAgentSecretName) {
      throw new Error(
        `Sandbox runtime configuration is incomplete for ${projectId}`,
      );
    }

    const secret = await this.coreApi.readNamespacedSecret({
      name: sandboxAgentSecretName,
      namespace,
    });

    const encodedSecret = secret.data?.SANDBOX_INTERNAL_SECRET;

    if (!encodedSecret) {
      throw new Error(`Sandbox credential is missing for project ${projectId}`);
    }

    const internalSecret = Buffer.from(encodedSecret, "base64").toString(
      "utf8",
    );

    if (!internalSecret) {
      throw new Error(`Sandbox credential is empty for project ${projectId}`);
    }

    const endpointOverride =
      process.env.SANDBOX_KUBERNETES_ENDPOINT_OVERRIDE?.replace(/\/+$/, "");

    return {
      baseUrl:
        endpointOverride ??
        `http://${sandboxAgentServiceName}.${namespace}.svc.cluster.local:4003`,
      internalSecret,
    };
  }
}

export const sandboxEndpointResolver: SandboxEndpointResolver =
  env.EXECUTION_PROVIDER === "kubernetes"
    ? new KubernetesSandboxEndpointResolver()
    : new LocalSandboxEndpointResolver();
