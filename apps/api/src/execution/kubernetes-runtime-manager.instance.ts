// import { env } from "../config/env.js";
// import { KubernetesRuntimeManager } from "./kubernetes-runtime-manager.js";

// const [nodeLabelKey, nodeLabelValue] =
//   env.KUBERNETES_SANDBOX_NODE_SELECTOR.split("=");

// if (!nodeLabelKey || !nodeLabelValue) {
//   throw new Error("KUBERNETES_SANDBOX_NODE_SELECTOR must use key=value format");
// }

// export const kubernetesRuntimeManager = new KubernetesRuntimeManager({
//   namespace: env.KUBERNETES_SANDBOX_NAMESPACE,
//   runtimeImage: env.KUBERNETES_RUNTIME_IMAGE,
//   sandboxAgentImage: env.KUBERNETES_SANDBOX_AGENT_IMAGE,
//   runtimeClassName: env.KUBERNETES_RUNTIME_CLASS,
//   nodeSelector: {
//     [nodeLabelKey]: nodeLabelValue,
//   },
//   tolerationKey: env.KUBERNETES_SANDBOX_TOLERATION_KEY,
// });

import { env } from "../config/env.js";
import { KubernetesRuntimeManager } from "./kubernetes-runtime-manager.js";

const nodeSelectorConfig = env.KUBERNETES_SANDBOX_NODE_SELECTOR;

const nodeSelector: Record<string, string> = {};

if (nodeSelectorConfig.trim()) {
  const separatorIndex = nodeSelectorConfig.indexOf("=");

  if (separatorIndex <= 0) {
    throw new Error(
      "KUBERNETES_SANDBOX_NODE_SELECTOR must use key=value format",
    );
  }

  const key = nodeSelectorConfig.slice(0, separatorIndex).trim();
  const value = nodeSelectorConfig.slice(separatorIndex + 1).trim();

  if (!key || !value) {
    throw new Error(
      "KUBERNETES_SANDBOX_NODE_SELECTOR must contain a non-empty key and value",
    );
  }

  nodeSelector[key] = value;
}

export const kubernetesRuntimeManager = new KubernetesRuntimeManager({
  namespace: env.KUBERNETES_SANDBOX_NAMESPACE,
  runtimeImage: env.KUBERNETES_RUNTIME_IMAGE,
  sandboxAgentImage: env.KUBERNETES_SANDBOX_AGENT_IMAGE,
  runtimeClassName: env.KUBERNETES_RUNTIME_CLASS,
  nodeSelector,
  tolerationKey: env.KUBERNETES_SANDBOX_TOLERATION_KEY,
});
