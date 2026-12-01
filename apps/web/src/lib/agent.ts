import { api, apiStream } from "./api";

export interface AgentToolActivity {
  id: string;
  toolName: string;
  title: string;
  status: "running" | "completed" | "failed";
  timestamp: string;
  message?: string;
  startedAt: string;
  completedAt?: string;
}

export interface AgentResponse {
  requestId: string;
  message: string;
  activities: AgentToolActivity[];
  usage: {
    inputTokens: number;
    outputTokens: number;
  };
}

interface AgentApiResponse {
  data: AgentResponse;
}

export interface PersistedChatMessage {
  id: string;
  role: "USER" | "ASSISTANT";
  content: string;
  status: "PENDING" | "COMPLETED" | "FAILED";
  activities: AgentToolActivity[] | null;
  createdAt: string;
  updatedAt: string;
}

interface ProjectConversationResponse {
  data: {
    id: string;
    messages: PersistedChatMessage[];
  };
}

interface CreateConversationTurnResponse {
  data: {
    conversationId: string;
    userMessage: PersistedChatMessage;
    assistantMessage: PersistedChatMessage;
  };
}

export async function getProjectConversation(projectId: string) {
  const response = await api<ProjectConversationResponse>(
    `/api/agent/${projectId}/conversation`,
  );

  return response.data;
}

export async function createConversationTurn(
  projectId: string,
  message: string,
) {
  const response = await api<CreateConversationTurnResponse>(
    `/api/agent/${projectId}/conversation/turns`,
    {
      method: "POST",
      body: JSON.stringify({ message }),
    },
  );

  return response.data;
}

export async function updateConversationMessage(
  projectId: string,
  messageId: string,
  input: {
    content: string;
    status: "COMPLETED" | "FAILED";
    activities?: AgentToolActivity[];
  },
) {
  const response = await api<{ data: PersistedChatMessage }>(
    `/api/agent/${projectId}/conversation/messages/${messageId}`,
    {
      method: "PATCH",
      body: JSON.stringify(input),
    },
  );

  return response.data;
}

export async function sendAgentMessage(
  projectId: string,
  message: string,
): Promise<AgentResponse> {
  const response = await api<AgentApiResponse>(`/api/agent/${projectId}/run`, {
    method: "POST",
    body: JSON.stringify({ message }),
  });

  return response.data;
}

export async function streamAgentMessage(
  projectId: string,
  message: string,
  onActivity: (activity: AgentToolActivity) => void,
): Promise<AgentResponse> {
  const response = await apiStream(`/api/agent/${projectId}/stream`, {
    method: "POST",
    body: JSON.stringify({ message }),
  });

  if (!response.body) {
    throw new Error("Agent stream is unavailable");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();

  let buffer = "";
  let completedResponse: AgentResponse | null = null;

  function processEvent(block: string) {
    const lines = block.split("\n");

    let eventName = "message";
    const dataLines: string[] = [];

    for (const line of lines) {
      if (line.startsWith("event:")) {
        eventName = line.slice(6).trim();
      }

      if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).trimStart());
      }
    }

    if (dataLines.length === 0) {
      return;
    }

    const data = JSON.parse(dataLines.join("\n"));

    if (eventName === "activity") {
      onActivity(data as AgentToolActivity);
      return;
    }

    if (eventName === "complete") {
      completedResponse = data as AgentResponse;
      return;
    }

    if (eventName === "error") {
      throw new Error(data.message ?? "Agent execution failed");
    }
  }

  try {
    while (true) {
      const { done, value } = await reader.read();

      if (done) {
        break;
      }

      buffer += decoder.decode(value, { stream: true });
      buffer = buffer.replace(/\r\n/g, "\n");

      let separatorIndex = buffer.indexOf("\n\n");

      while (separatorIndex !== -1) {
        const block = buffer.slice(0, separatorIndex);

        buffer = buffer.slice(separatorIndex + 2);

        processEvent(block);

        separatorIndex = buffer.indexOf("\n\n");
      }
    }

    buffer += decoder.decode();

    if (buffer.trim()) {
      processEvent(buffer);
    }

    if (!completedResponse) {
      throw new Error("Agent stream ended without a final response");
    }

    return completedResponse;
  } finally {
    reader.releaseLock();
  }
}

export interface FileGenerationEvent {
  type: "started" | "delta" | "completed" | "failed";
  toolId: string;
  filePath: string;
  operation: "create" | "update";
  content?: string;
  message?: string;
}

export async function streamAgentCode(
  projectId: string,
  message: string,
  onFileEvent: (event: FileGenerationEvent) => void,
  onActivity: (activity: AgentToolActivity) => void,
): Promise<AgentResponse> {
  const response = await apiStream(`/api/agent/${projectId}/run/code-stream`, {
    method: "POST",
    body: JSON.stringify({ message }),
  });

  const reader = response.body!.getReader();
  const decoder = new TextDecoder();

  let buffer = "";
  let result: AgentResponse | null = null;

  function processEvent(block: string) {
    let eventName = "message";
    const dataLines: string[] = [];

    for (const line of block.split("\n")) {
      if (line.startsWith("event:")) {
        eventName = line.slice(6).trim();
      }

      if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).trimStart());
      }
    }

    if (!dataLines.length) return;

    const data = JSON.parse(dataLines.join("\n"));

    if (eventName === "file") {
      onFileEvent(data as FileGenerationEvent);
    } else if (eventName === "activity") {
      onActivity(data as AgentToolActivity);
    } else if (eventName === "complete") {
      result = data as AgentResponse;
    } else if (eventName === "error") {
      throw new Error(data.message ?? "Code generation failed");
    }
  }

  try {
    while (true) {
      const { done, value } = await reader.read();

      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      buffer = buffer.replace(/\r\n/g, "\n");

      let separator = buffer.indexOf("\n\n");

      while (separator !== -1) {
        processEvent(buffer.slice(0, separator));
        buffer = buffer.slice(separator + 2);
        separator = buffer.indexOf("\n\n");
      }
    }

    buffer += decoder.decode();

    if (buffer.trim()) {
      processEvent(buffer);
    }

    if (!result) {
      throw new Error("Agent stream ended without a final response");
    }

    return result;
  } finally {
    reader.releaseLock();
  }
}
