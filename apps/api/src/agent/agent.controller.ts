import type { Response } from "express";
import { z } from "zod";

import type { AuthenticatedRequest } from "../auth/auth.middleware.js";
import { AppError } from "../errors/app-error.js";
import { runAgent, streamAgent, streamAgentCode } from "./agent.service.js";

const runAgentSchema = z
  .object({
    message: z.string().trim().min(1).max(20_000),
  })
  .strict();

export async function runAgentController(
  req: AuthenticatedRequest,
  res: Response,
) {
  const { projectId } = req.params;
  const { message } = runAgentSchema.parse(req.body);

  const authorization = req.headers.authorization;

  if (!authorization?.startsWith("Bearer ")) {
    throw new AppError(401, "Authentication required");
  }

  const accessToken = authorization.slice(7);

  const result = await runAgent({
    userId: req.user.id,
    projectId,
    accessToken,
    message,
  });

  return res.status(200).json({
    data: result,
  });
}

export async function streamAgentCodeController(
  req: AuthenticatedRequest,
  res: Response,
) {
  const { projectId } = req.params;
  const { message } = runAgentSchema.parse(req.body);

  const authorization = req.headers.authorization;

  if (!authorization?.startsWith("Bearer ")) {
    throw new AppError(401, "Authentication required");
  }

  const accessToken = authorization.slice(7);
  const abortController = new AbortController();

  res.on("close", () => {
    if (!res.writableEnded) {
      abortController.abort();
    }
  });

  const upstream = await streamAgentCode({
    userId: req.user.id,
    projectId,
    accessToken,
    message,
    signal: abortController.signal,
  });

  res.status(200).set({
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });

  res.flushHeaders();

  const reader = upstream.body!.getReader();

  try {
    while (true) {
      const { done, value } = await reader.read();

      if (done || res.destroyed) break;

      if (!res.write(value)) {
        await new Promise<void>((resolve) => {
          res.once("drain", resolve);
        });
      }
    }
  } catch (error) {
    if (!abortController.signal.aborted) {
      console.error("Agent code stream proxy error:", error);
    }
  } finally {
    reader.releaseLock();

    if (!res.destroyed && !res.writableEnded) {
      res.end();
    }
  }
}

export async function streamAgentController(
  req: AuthenticatedRequest,
  res: Response,
) {
  const { projectId } = req.params;
  const { message } = runAgentSchema.parse(req.body);

  const authorization = req.headers.authorization;

  if (!authorization?.startsWith("Bearer ")) {
    throw new AppError(401, "Authentication required");
  }

  const accessToken = authorization.slice(7);
  const abortController = new AbortController();

  res.on("close", () => {
    if (!res.writableEnded) {
      abortController.abort();
    }
  });

  const upstream = await streamAgent(
    {
      userId: req.user.id,
      projectId,
      accessToken,
      message,
    },
    abortController.signal,
  );

  if (!upstream.body) {
    throw new AppError(502, "Agent worker returned an empty stream");
  }

  res.status(200).set({
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });

  res.flushHeaders();

  const reader = upstream.body.getReader();

  try {
    while (true) {
      const { done, value } = await reader.read();

      if (done || res.destroyed) {
        break;
      }

      if (!res.write(value)) {
        await new Promise<void>((resolve) => {
          res.once("drain", resolve);
        });
      }
    }
  } catch (error) {
    if (!abortController.signal.aborted) {
      console.error("Agent stream proxy failed:", error);
    }
  } finally {
    reader.releaseLock();

    if (!res.destroyed && !res.writableEnded) {
      res.end();
    }
  }
}
