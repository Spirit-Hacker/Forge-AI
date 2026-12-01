import { Router } from "express";

import { authMiddleware } from "../auth/auth.middleware.js";
import { asyncHandler } from "../middleware/async.handler.js";
import {
  runAgentController,
  streamAgentCodeController,
  streamAgentController,
} from "./agent.controller.js";
import {
  createConversationTurnController,
  getConversationController,
  updateConversationMessageController,
} from "./conversation.controller.js";

const router = Router();

router.use(authMiddleware);

router.post("/:projectId/run", asyncHandler(runAgentController));
router.post("/:projectId/stream", asyncHandler(streamAgentController));
router.post(
  "/:projectId/run/code-stream",
  asyncHandler(streamAgentCodeController),
);

router.get("/:projectId/conversation", asyncHandler(getConversationController));

router.post(
  "/:projectId/conversation/turns",
  asyncHandler(createConversationTurnController),
);

router.patch(
  "/:projectId/conversation/messages/:messageId",
  asyncHandler(updateConversationMessageController),
);

export default router;
