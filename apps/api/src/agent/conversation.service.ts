import { db } from "@forge/db";

import { AppError } from "../errors/app-error.js";
import { getProject } from "../services/project.service.js";

export async function getProjectConversation(
  userId: string,
  projectId: string,
) {
  const project = await getProject(userId, projectId);

  if (!project) {
    throw new AppError(404, "Project not found");
  }

  const conversation = await db.projectConversation.upsert({
    where: {
      projectId,
    },
    create: {
      projectId,
    },
    update: {},
    include: {
      messages: {
        orderBy: {
          createdAt: "asc",
        },
      },
    },
  });

  return conversation;
}

export async function createConversationTurn(
  userId: string,
  projectId: string,
  message: string,
) {
  const project = await getProject(userId, projectId);

  if (!project) {
    throw new AppError(404, "Project not found");
  }

  return db.$transaction(async (tx) => {
    const conversation = await tx.projectConversation.upsert({
      where: {
        projectId,
      },
      create: {
        projectId,
      },
      update: {},
    });

    const userMessage = await tx.chatMessage.create({
      data: {
        conversationId: conversation.id,
        role: "USER",
        content: message,
        status: "COMPLETED",
      },
    });

    const assistantMessage = await tx.chatMessage.create({
      data: {
        conversationId: conversation.id,
        role: "ASSISTANT",
        content: "",
        status: "PENDING",
      },
    });

    return {
      conversationId: conversation.id,
      userMessage,
      assistantMessage,
    };
  });
}

interface UpdateConversationMessageInput {
  content: string;
  status: "COMPLETED" | "FAILED";
  activities?: unknown[];
}

export async function updateConversationMessage(
  userId: string,
  projectId: string,
  messageId: string,
  input: UpdateConversationMessageInput,
) {
  const project = await getProject(userId, projectId);

  if (!project) {
    throw new AppError(404, "Project not found");
  }

  const existingMessage = await db.chatMessage.findFirst({
    where: {
      id: messageId,
      conversation: {
        projectId,
      },
    },
  });

  if (!existingMessage) {
    throw new AppError(404, "Conversation message not found");
  }

  if (existingMessage.role !== "ASSISTANT") {
    throw new AppError(400, "Only assistant messages can be updated");
  }

  return db.chatMessage.update({
    where: {
      id: messageId,
    },
    data: {
      content: input.content,
      status: input.status,
      activities:
        input.activities === undefined
          ? undefined
          : JSON.parse(JSON.stringify(input.activities)),
    },
  });
}
