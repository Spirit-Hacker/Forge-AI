import { env } from "../config/env.js";
import { sandboxEndpointResolver } from "./sandbox-endpoint.resolver.js";

export interface SandboxWorkspaceEntry {
  name: string;
  path: string;
  type: "file" | "directory";
  size: number;
  modifiedAt: string;
}

export interface SandboxFile {
  path: string;
  content: Buffer;
}

export class SandboxClient {
  private async request(
    projectId: string,
    pathname: string,
    init: RequestInit = {},
  ): Promise<Response> {
    const endpoint = await sandboxEndpointResolver.resolve(projectId);
    const url = new URL(pathname, `${endpoint.baseUrl}/`);

    const controller = new AbortController();

    const timeout = setTimeout(
      () => controller.abort(),
      env.SANDBOX_REQUEST_TIMEOUT_MS,
    );

    try {
      const headers = new Headers(init.headers);

      headers.set("x-forge-internal-secret", endpoint.internalSecret);

      const response = await fetch(url, {
        ...init,
        headers,
        signal: controller.signal,
      });

      if (!response.ok) {
        const body = await response.text().catch(() => "");

        throw new Error(
          `Sandbox request failed (${response.status}): ${
            body || response.statusText
          }`,
        );
      }

      return response;
    } catch (error) {
      if (controller.signal.aborted) {
        throw new Error(`Sandbox request timed out for project ${projectId}`);
      }

      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }

  async health(projectId: string): Promise<boolean> {
    try {
      const endpoint = await sandboxEndpointResolver.resolve(projectId);

      const response = await fetch(new URL("/health", `${endpoint.baseUrl}/`), {
        headers: {
          "x-forge-internal-secret": endpoint.internalSecret,
        },
        signal: AbortSignal.timeout(5000),
      });

      if (!response.ok) {
        console.error(
          `[sandbox] Health check failed for ${projectId}:`,
          response.status,
          await response.text().catch(() => ""),
        );

        return false;
      }

      return true;
    } catch (error) {
      console.error(`[sandbox] Health check error for ${projectId}:`, error);

      return false;
    }
  }

  async listFiles(
    projectId: string,
    directory = "root",
  ): Promise<SandboxWorkspaceEntry[]> {
    const query = new URLSearchParams({ path: directory });

    const response = await this.request(
      projectId,
      `/workspace/files?${query.toString()}`,
    );

    const result = (await response.json()) as {
      entries: SandboxWorkspaceEntry[];
    };

    return result.entries;
  }

  async readFile(projectId: string, filePath: string): Promise<Buffer> {
    const query = new URLSearchParams({ path: filePath });

    const response = await this.request(
      projectId,
      `/workspace/file?${query.toString()}`,
    );

    return Buffer.from(await response.arrayBuffer());
  }

  async writeFile(
    projectId: string,
    filePath: string,
    content: Buffer,
  ): Promise<void> {
    const query = new URLSearchParams({ path: filePath });

    await this.request(projectId, `/workspace/file?${query.toString()}`, {
      method: "PUT",
      headers: {
        "content-type": "application/octet-stream",
      },
      body: new Uint8Array(content),
    });
  }

  async deleteFile(projectId: string, filePath: string): Promise<void> {
    const query = new URLSearchParams({ path: filePath });

    await this.request(projectId, `/workspace/file?${query.toString()}`, {
      method: "DELETE",
    });
  }

  async createDirectory(
    projectId: string,
    directoryPath: string,
  ): Promise<void> {
    await this.request(projectId, "/workspace/directories", {
      method: "POST",
      headers: {
        "content-type": "application/json",
      },
      body: JSON.stringify({ path: directoryPath }),
    });
  }

  async renameFile(
    projectId: string,
    oldPath: string,
    newPath: string,
  ): Promise<void> {
    await this.request(projectId, "/workspace/rename", {
      method: "POST",
      headers: {
        "content-type": "application/json",
      },
      body: JSON.stringify({ oldPath, newPath }),
    });
  }
}

export const sandboxClient = new SandboxClient();
