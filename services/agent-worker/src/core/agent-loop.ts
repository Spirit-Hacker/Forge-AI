import type {
  LLMProvider,
  ProviderContentBlock,
  ProviderMessage,
} from "../providers/provider.interface.js";

import type { ToolRegistry } from "../tools/tool.registry.js";
import type {
  ToolActivity,
  ToolActivityListener,
} from "../tools/tool.interface.js";
import type { AgentToolContext } from "../types/project-context.js";

interface AgentLoopInput {
  provider: LLMProvider;
  tools: ToolRegistry;
  context: AgentToolContext;
  systemPrompt: string;
  userMessage: string;
  maxRounds?: number;
  onToolActivity?: ToolActivityListener;
  onFileGeneration?: FileGenerationListener;
}

interface AgentLoopResult {
  message: string;
  activities: ToolActivity[];
  usage: {
    inputTokens: number;
    outputTokens: number;
  };
}

export interface FileGenerationEvent {
  type: "started" | "delta" | "completed" | "failed";
  toolId: string;
  filePath: string;
  operation: "create" | "update";
  content?: string;
  message?: string;
}

type FileGenerationListener = (event: FileGenerationEvent) => void;

const DEFAULT_MAX_ROUNDS = 10;

function extractJsonStringState(
  json: string,
  key: string,
): { value: string; complete: boolean } | null {
  const pattern = new RegExp(`"${key}"\\s*:\\s*"`);
  const match = pattern.exec(json);

  if (!match) return null;

  const start = match.index + match[0].length;
  const remaining = json.slice(start);

  let escaped = false;
  let raw = "";
  let complete = false;

  for (const character of remaining) {
    if (!escaped && character === '"') {
      complete = true;
      break;
    }

    raw += character;

    if (escaped) {
      escaped = false;
    } else if (character === "\\") {
      escaped = true;
    }
  }

  for (let end = raw.length; end >= 0; end--) {
    try {
      return {
        value: JSON.parse(`"${raw.slice(0, end)}"`) as string,
        complete,
      };
    } catch {
      // Decode the longest valid prefix.
    }
  }

  return { value: "", complete };
}

function extractPartialJsonString(json: string, key: string): string | null {
  const keyPattern = new RegExp(`"${key}"\\s*:\\s*"`);
  const match = keyPattern.exec(json);

  if (!match) {
    return null;
  }

  const start = match.index + match[0].length;
  const remaining = json.slice(start);

  let escaped = false;
  let raw = "";

  for (const character of remaining) {
    if (!escaped && character === '"') {
      break;
    }

    raw += character;

    if (escaped) {
      escaped = false;
    } else if (character === "\\") {
      escaped = true;
    }
  }

  // A streamed JSON string can end in the middle of an escape sequence.
  // Decode the longest valid prefix without losing the next fragment.
  for (let end = raw.length; end >= 0; end--) {
    try {
      return JSON.parse(`"${raw.slice(0, end)}"`) as string;
    } catch {
      // Try a shorter valid prefix.
    }
  }

  return "";
}

export async function runAgentLoop(
  input: AgentLoopInput,
): Promise<AgentLoopResult> {
  const {
    provider,
    tools,
    context,
    systemPrompt,
    userMessage,
    maxRounds = DEFAULT_MAX_ROUNDS,
  } = input;

  const messages: ProviderMessage[] = [
    {
      role: "user",
      content: userMessage,
    },
  ];

  const activities: ToolActivity[] = [];

  let inputTokens = 0;
  let outputTokens = 0;

  for (let round = 0; round < maxRounds; round++) {
    type StreamedToolInput = {
      id?: string;
      name?: string;
      json: string;
      filePath?: string;
      emittedContent: string;
      operation: "create" | "update";
      started: boolean;
      oldText?: string;
      oldTextComplete: boolean;
      baseContentPromise?: Promise<string>;
      processing: Promise<void>;
    };
    const streamedToolInputs = new Map<number, StreamedToolInput>();

    const response = await provider.streamMessage(
      {
        system: systemPrompt,
        messages,
        tools: tools.getProviderTools(),
      },
      () => {
        // Text deltas can be connected to chat streaming later.
      },
      (delta) => {
        const state = streamedToolInputs.get(delta.index) ?? {
          json: "",
          emittedContent: "",
          operation: "create" as const,
          started: false,
          oldTextComplete: false,
          processing: Promise.resolve(),
        };

        if (delta.id) state.id = delta.id;
        if (delta.name) state.name = delta.name;

        state.json += delta.partialJson;

        // WRITE FILE: stream newly generated file content.
        if (state.name === "write_file") {
          const filePath = extractPartialJsonString(state.json, "filePath");

          if (filePath) {
            state.filePath = filePath;
          }

          const streamedContent = extractPartialJsonString(
            state.json,
            "content",
          );

          if (state.filePath && streamedContent !== null && !state.started) {
            state.started = true;

            input.onFileGeneration?.({
              type: "started",
              toolId: state.id ?? `tool-${delta.index}`,
              filePath: state.filePath,
              operation: "create",
            });
          }

          if (
            state.started &&
            streamedContent !== null &&
            streamedContent.length > state.emittedContent.length
          ) {
            const contentDelta = streamedContent.slice(
              state.emittedContent.length,
            );

            state.emittedContent = streamedContent;

            if (contentDelta) {
              input.onFileGeneration?.({
                type: "delta",
                toolId: state.id ?? `tool-${delta.index}`,
                filePath: state.filePath!,
                operation: "create",
                content: contentDelta,
              });
            }
          }
        }

        // EDIT FILE: stream the complete resulting file.
        if (state.name === "edit_file") {
          state.operation = "update";

          const filePath = extractPartialJsonString(state.json, "filePath");

          if (filePath) {
            state.filePath = filePath;
          }

          const oldTextState = extractJsonStringState(state.json, "oldText");

          if (oldTextState) {
            state.oldText = oldTextState.value;
            state.oldTextComplete = oldTextState.complete;
          }

          const newTextState = extractPartialJsonString(state.json, "newText");

          if (
            state.filePath &&
            state.oldTextComplete &&
            state.oldText !== undefined &&
            newTextState !== null
          ) {
            if (!state.baseContentPromise) {
              state.baseContentPromise = context.workspace.readFile(
                context.project,
                state.filePath,
              );
            }

            // Preserve the order of streamed updates while the base file loads.
            state.processing = state.processing
              .then(async () => {
                const originalContent = await state.baseContentPromise!;

                const firstIndex = originalContent.indexOf(state.oldText!);

                if (firstIndex === -1) {
                  return;
                }

                const secondIndex = originalContent.indexOf(
                  state.oldText!,
                  firstIndex + state.oldText!.length,
                );

                if (secondIndex !== -1) {
                  return;
                }

                const updatedContent =
                  originalContent.slice(0, firstIndex) +
                  newTextState +
                  originalContent.slice(firstIndex + state.oldText!.length);

                if (!state.started) {
                  state.started = true;

                  input.onFileGeneration?.({
                    type: "started",
                    toolId: state.id ?? `tool-${delta.index}`,
                    filePath: state.filePath!,
                    operation: "update",
                    content: originalContent,
                  });
                }

                if (updatedContent !== state.emittedContent) {
                  state.emittedContent = updatedContent;

                  input.onFileGeneration?.({
                    type: "delta",
                    toolId: state.id ?? `tool-${delta.index}`,
                    filePath: state.filePath!,
                    operation: "update",
                    content: updatedContent,
                  });
                }
              })
              .catch((error) => {
                console.error("Failed to prepare streamed file edit:", error);
              });
          }
        }

        streamedToolInputs.set(delta.index, state);
      },
    );

    await Promise.all(
      Array.from(streamedToolInputs.values()).map((state) => state.processing),
    );

    inputTokens += response.usage.inputTokens;
    outputTokens += response.usage.outputTokens;

    messages.push({
      role: "assistant",
      content: response.content,
    });

    const text = response.content
      .filter(
        (block): block is Extract<ProviderContentBlock, { type: "text" }> =>
          block.type === "text",
      )
      .map((block) => block.text)
      .join("\n");

    const toolCalls = response.content.filter(
      (block): block is Extract<ProviderContentBlock, { type: "tool_use" }> =>
        block.type === "tool_use",
    );

    if (toolCalls.length === 0) {
      return {
        message: text,
        activities,
        usage: {
          inputTokens,
          outputTokens,
        },
      };
    }

    const toolResults: ProviderContentBlock[] = [];

    for (const toolCall of toolCalls) {
      const result = await tools.execute(
        toolCall.name,
        toolCall.input,
        context,
        (activity) => {
          const existingIndex = activities.findIndex(
            (item) => item.id === activity.id,
          );

          if (existingIndex === -1) {
            activities.push(activity);
          } else {
            activities[existingIndex] = activity;
          }

          input.onToolActivity?.(activity);
        },
      );

      if (toolCall.name === "write_file" || toolCall.name === "edit_file") {
        const streamedState = Array.from(streamedToolInputs.values()).find(
          (state) => state.id === toolCall.id,
        );

        if (streamedState?.started && streamedState.filePath) {
          input.onFileGeneration?.({
            type: result.success ? "completed" : "failed",
            toolId: toolCall.id,
            filePath: streamedState.filePath,
            operation: streamedState.operation,
            message: result.success
              ? "File saved successfully"
              : (result.activityMessage ?? "File generation failed"),
          });
        }
      }

      toolResults.push({
        type: "tool_result",
        tool_use_id: toolCall.id,
        content: result.content,
        is_error: !result.success,
      });
    }

    messages.push({
      role: "user",
      content: toolResults,
    });
  }

  return {
    message:
      "I reached the maximum number of tool execution rounds. Please review the current project state and try again.",
    activities,
    usage: {
      inputTokens,
      outputTokens,
    },
  };
}
