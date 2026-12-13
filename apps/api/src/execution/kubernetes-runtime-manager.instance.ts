import { env } from "../config/env.js";
import { KubernetesRuntimeManager } from "./kubernetes-runtime-manager.js";

export const kubernetesRuntimeManager = new KubernetesRuntimeManager({
  namespace: env.KUBERNETES_SANDBOX_NAMESPACE,
  runtimeImage: env.KUBERNETES_RUNTIME_IMAGE,
  sandboxAgentImage: env.KUBERNETES_SANDBOX_AGENT_IMAGE,
  runtimeClassName: env.KUBERNETES_RUNTIME_CLASS,

  nodeSelector: Object.fromEntries([
    env.KUBERNETES_SANDBOX_NODE_SELECTOR.split("="),
  ]),

  tolerationKey: env.KUBERNETES_SANDBOX_TOLERATION_KEY,
});
