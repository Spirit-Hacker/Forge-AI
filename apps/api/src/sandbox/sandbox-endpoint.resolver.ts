import { env } from "../config/env.js";

export interface SandboxEndpointResolver {
  resolve(projectId: string): Promise<string>;
}

/**
 * Initial local resolver.
 *
 * Kubernetes will later replace this with a resolver that looks up
 * the project's runtime identity and corresponding Kubernetes Service.
 */
class EnvironmentSandboxEndpointResolver implements SandboxEndpointResolver {
  async resolve(_projectId: string): Promise<string> {
    return env.SANDBOX_BASE_URL.replace(/\/+$/, "");
  }
}

export const sandboxEndpointResolver = new EnvironmentSandboxEndpointResolver();
