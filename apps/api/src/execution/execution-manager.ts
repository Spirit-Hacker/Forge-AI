import { createExecutionEnvironment } from "./execution-environment.factory.js";
import type { ExecutionEnvironment } from "./execution-environment.js";

interface ExecutionSession {
  projectId: string;
  environment: ExecutionEnvironment;
}

class ExecutionManager {
  private readonly sessions = new Map<string, ExecutionSession>();

  private readonly pending = new Map<string, Promise<ExecutionEnvironment>>();

  async getOrCreate(projectId: string): Promise<ExecutionEnvironment> {
    const existing = this.sessions.get(projectId);

    if (existing && (await existing.environment.isRunning())) {
      return existing.environment;
    }

    if (existing) {
      this.sessions.delete(projectId);
    }

    const pending = this.pending.get(projectId);

    if (pending) {
      return pending;
    }

    const creation = this.createEnvironment(projectId);

    this.pending.set(projectId, creation);

    try {
      return await creation;
    } finally {
      if (this.pending.get(projectId) === creation) {
        this.pending.delete(projectId);
      }
    }
  }

  private async createEnvironment(
    projectId: string,
  ): Promise<ExecutionEnvironment> {
    const environment = await createExecutionEnvironment({
      projectId,
    });

    await environment.start();

    this.sessions.set(projectId, {
      projectId,
      environment,
    });

    return environment;
  }

  async close(projectId: string): Promise<void> {
    const pending = this.pending.get(projectId);

    if (pending) {
      try {
        await pending;
      } catch {
        // Environment creation failed.
      }
    }

    const session = this.sessions.get(projectId);

    if (!session) {
      return;
    }

    await session.environment.kill();

    this.sessions.delete(projectId);
  }

  get(projectId: string): ExecutionEnvironment | undefined {
    return this.sessions.get(projectId)?.environment;
  }
}

export const executionManager = new ExecutionManager();
