import type { Response } from "express";
import { z } from "zod";

import type { AuthenticatedRequest } from "../auth/auth.middleware.js";
import { AppError } from "../errors/app-error.js";

import {
  createConversationTurn,
  getProjectConversation,
  updateConversationMessage,
} from "./conversation.service.js";

const createTurnSchema = z
  .object({
    message: z.string().trim().min(1).max(20_000),
  })
  .strict();

const updateMessageSchema = z
  .object({
    content: z.string().max(200_000),
    status: z.enum(["COMPLETED", "FAILED"]),
    activities: z.array(z.unknown()).max(500).optional(),
  })
  .strict();

export async function getConversationController(
  req: AuthenticatedRequest,
  res: Response,
) {
  const conversation = await getProjectConversation(
    req.user.id,
    req.params.projectId,
  );

  return res.status(200).json({
    data: conversation,
  });
}

export async function createConversationTurnController(
  req: AuthenticatedRequest,
  res: Response,
) {
  const { message } = createTurnSchema.parse(req.body);

  const result = await createConversationTurn(
    req.user.id,
    req.params.projectId,
    message,
  );

  return res.status(201).json({
    data: result,
  });
}

export async function updateConversationMessageController(
  req: AuthenticatedRequest,
  res: Response,
) {
  const input = updateMessageSchema.parse(req.body);

  const message = await updateConversationMessage(
    req.user.id,
    req.params.projectId,
    req.params.messageId,
    input,
  );

  return res.status(200).json({
    data: message,
  });
}
