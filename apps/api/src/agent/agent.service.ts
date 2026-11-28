import crypto from "node:crypto";

import { env } from "../config/env.js";
import { AppError } from "../errors/app-error.js";
import { getProject } from "../services/project.service.js";

interface RunAgentInput {
  userId: string;
  projectId: string;
  accessToken: string;
  message: string;
}

export async function runAgent(input: RunAgentInput) {
  const project = await getProject(input.userId, input.projectId);

  if (!project) {
    throw new AppError(404, "Project not found");
  }

  const requestId = crypto.randomUUID();

  let response: Response;

  try {
    response = await fetch(`${env.AGENT_WORKER_URL}/internal/agent/run`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-forge-internal-secret": env.AGENT_WORKER_SECRET,
        Authorization: `Bearer ${input.accessToken}`,
      },
      body: JSON.stringify({
        requestId,
        userId: input.userId,
        projectId: input.projectId,
        message: input.message,
      }),
      signal: AbortSignal.timeout(120_000),
    });
  } catch {
    throw new AppError(503, "Agent worker is unavailable");
  }

  if (!response.ok) {
    const workerError = await response.text();

    console.error("Agent worker error:", {
      status: response.status,
      error: workerError,
    });

    throw new AppError(502, "Agent worker request failed");
  }

  const result = await response.json();

  return result.data;
}

interface StreamAgentInput extends RunAgentInput {
  signal: AbortSignal;
}

export async function streamAgentCode(input: StreamAgentInput) {
  const project = await getProject(input.userId, input.projectId);

  if (!project) {
    throw new AppError(404, "Project not found");
  }

  let response: Response;

  try {
    response = await fetch(
      `${env.AGENT_WORKER_URL}/internal/agent/run/code-stream`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-forge-internal-secret": env.AGENT_WORKER_SECRET,
          Authorization: `Bearer ${input.accessToken}`,
        },
        body: JSON.stringify({
          requestId: crypto.randomUUID(),
          userId: input.userId,
          projectId: input.projectId,
          message: input.message,
        }),
        signal: input.signal,
      },
    );
  } catch {
    if (input.signal.aborted) {
      throw new AppError(499, "Agent stream was cancelled");
    }

    throw new AppError(503, "Agent worker is unavailable");
  }

  if (!response.ok || !response.body) {
    const error = await response.text().catch(() => "");

    console.error("Agent code stream failed:", {
      status: response.status,
      error,
    });

    throw new AppError(502, "Agent worker stream failed");
  }

  return response;
}

export async function streamAgent(
  input: RunAgentInput,
  signal: AbortSignal,
): Promise<Response> {
  const project = await getProject(input.userId, input.projectId);

  if (!project) {
    throw new AppError(404, "Project not found");
  }

  let response: Response;

  try {
    response = await fetch(
      `${env.AGENT_WORKER_URL}/internal/agent/run/stream`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-forge-internal-secret": env.AGENT_WORKER_SECRET,
          Authorization: `Bearer ${input.accessToken}`,
        },
        body: JSON.stringify({
          requestId: crypto.randomUUID(),
          userId: input.userId,
          projectId: input.projectId,
          message: input.message,
        }),
        signal: AbortSignal.any([signal, AbortSignal.timeout(300_000)]),
      },
    );
  } catch (error) {
    if (signal.aborted) {
      throw error;
    }

    throw new AppError(503, "Agent worker is unavailable");
  }

  if (!response.ok) {
    const workerError = await response.text();

    console.error("Agent worker stream error:", {
      status: response.status,
      error: workerError,
    });

    throw new AppError(502, "Agent worker stream failed");
  }

  return response;
}
