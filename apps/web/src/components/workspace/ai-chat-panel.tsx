"use client";

import { FormEvent, KeyboardEvent, useEffect, useRef, useState } from "react";

import {
  AgentToolActivity,
  streamAgentCode,
  FileGenerationEvent,
  PersistedChatMessage,
  getProjectConversation,
  createConversationTurn,
  updateConversationMessage,
} from "@/lib/agent";

interface AIChatPanelProps {
  projectId: string;
  isOpen: boolean;
  onClose: () => void;
  onFileGeneration: (event: FileGenerationEvent) => void;
}

type ChatMessage = {
  id: string;
  role: "user" | "assistant" | "error";
  content: string;
  activities?: AgentToolActivity[];
  status?: "PENDING" | "COMPLETED" | "FAILED";
};

function createMessageId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function mapPersistedMessage(
  message: PersistedChatMessage,
  showInterrupted = false,
): ChatMessage {
  const interrupted =
    showInterrupted &&
    message.role === "ASSISTANT" &&
    message.status === "PENDING";

  return {
    id: message.id,
    role:
      message.status === "FAILED" || interrupted
        ? "error"
        : (message.role.toLowerCase() as "user" | "assistant"),

    content: interrupted
      ? "This response was interrupted before completion. You can continue by sending another message."
      : message.content,

    activities: message.activities ?? [],
    status: message.status,
  };
}

export default function AIChatPanel({
  projectId,
  isOpen,
  onClose,
  onFileGeneration,
}: AIChatPanelProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const [loadingHistory, setLoadingHistory] = useState(true);

  useEffect(() => {
    let cancelled = false;

    async function loadConversation() {
      setLoadingHistory(true);

      try {
        const conversation = await getProjectConversation(projectId);

        if (!cancelled) {
          setMessages(
            conversation.messages.map((message) =>
              mapPersistedMessage(message, true),
            ),
          );
        }
      } catch (error) {
        if (!cancelled) {
          setMessages([
            {
              id: createMessageId(),
              role: "error",
              content:
                error instanceof Error
                  ? error.message
                  : "Unable to load conversation history.",
            },
          ]);
        }
      } finally {
        if (!cancelled) {
          setLoadingHistory(false);
        }
      }
    }

    void loadConversation();

    return () => {
      cancelled = true;
    };
  }, [projectId]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({
      behavior: "smooth",
      block: "end",
    });
  }, [messages, sending]);

  async function handleSend(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();

    const message = input.trim();

    if (!message || sending || loadingHistory) {
      return;
    }

    setInput("");
    setSending(true);

    let assistantMessageId: string | null = null;
    let latestActivities: AgentToolActivity[] = [];

    try {
      // Persist the user message and create a pending assistant message.
      const turn = await createConversationTurn(projectId, message);

      assistantMessageId = turn.assistantMessage.id;

      setMessages((current) => [
        ...current,
        mapPersistedMessage(turn.userMessage),
        mapPersistedMessage(turn.assistantMessage),
      ]);

      const response = await streamAgentCode(
        projectId,
        message,
        onFileGeneration,
        (activity: AgentToolActivity) => {
          const activityIndex = latestActivities.findIndex(
            (existing) => existing.id === activity.id,
          );

          if (activityIndex === -1) {
            latestActivities = [...latestActivities, activity];
          } else {
            latestActivities = latestActivities.map((existing) =>
              existing.id === activity.id ? activity : existing,
            );
          }

          setMessages((current) =>
            current.map((item) => {
              if (item.id !== assistantMessageId) {
                return item;
              }

              return {
                ...item,
                activities: latestActivities,
              };
            }),
          );
        },
      );

      // Persist the completed assistant response.
      await updateConversationMessage(projectId, assistantMessageId, {
        content: response.message,
        status: "COMPLETED",
        activities: response.activities,
      });

      setMessages((current) =>
        current.map((item) =>
          item.id === assistantMessageId
            ? {
                ...item,
                role: "assistant",
                content: response.message,
                activities: response.activities,
                status: "COMPLETED",
              }
            : item,
        ),
      );
    } catch (error) {
      const errorMessage =
        error instanceof Error
          ? error.message
          : "Something went wrong while contacting Forge AI.";

      if (assistantMessageId) {
        try {
          await updateConversationMessage(projectId, assistantMessageId, {
            content: errorMessage,
            status: "FAILED",
            activities: latestActivities,
          });
        } catch (persistenceError) {
          console.error("Failed to persist assistant error:", persistenceError);
        }

        setMessages((current) =>
          current.map((item) =>
            item.id === assistantMessageId
              ? {
                  ...item,
                  role: "error",
                  content: errorMessage,
                  activities: latestActivities,
                  status: "FAILED",
                }
              : item,
          ),
        );
      } else {
        // The turn could not be created in the database.
        setMessages((current) => [
          ...current,
          {
            id: createMessageId(),
            role: "error",
            content: errorMessage,
          },
        ]);
      }
    } finally {
      setSending(false);
      textareaRef.current?.focus();
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void handleSend();
    }
  }

  return (
    <aside
      className={`forge-ai-panel ${isOpen ? "flex" : "hidden"} "flex h-full w-[380px] max-w-[45vw] shrink-0 flex-col border-l border-zinc-800 bg-zinc-950"`}
    >
      {/* Header */}
      <div className="forge-ai-header flex h-12 shrink-0 items-center justify-between border-b border-zinc-800 px-4">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-violet-500/15 text-sm text-violet-300">
            ✦
          </div>

          <div>
            <div className="text-sm font-medium text-zinc-100">Forge AI</div>
            <div className="text-[10px] text-zinc-500">AI coding assistant</div>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close AI assistant"
          className="rounded-md px-2 py-1 text-lg text-zinc-500 transition hover:bg-zinc-800 hover:text-white"
        >
          ×
        </button>
      </div>

      {loadingHistory && (
        <div className="py-3 text-center text-xs text-zinc-500">
          Loading conversation...
        </div>
      )}

      {/* Messages */}
      <div className="forge-ai-messages flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
        {messages.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center px-4 text-center">
            <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-violet-500/20 bg-violet-500/10 text-2xl text-violet-300">
              ✦
            </div>

            <h2 className="text-base font-medium text-zinc-100">
              Build with Forge AI
            </h2>

            <p className="mt-2 max-w-[260px] text-xs leading-5 text-zinc-500">
              Ask questions about your project, inspect files, or ask Forge AI
              to make changes to your code.
            </p>

            <div className="mt-6 w-full space-y-2">
              {[
                "Explain my project structure",
                "Read my package.json",
                "Create a simple landing page",
              ].map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  onClick={() => setInput(suggestion)}
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-900/60 px-3 py-2.5 text-left text-xs text-zinc-400 transition hover:border-zinc-700 hover:bg-zinc-900 hover:text-zinc-200"
                >
                  {suggestion}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((message) => {
            const isUser = message.role === "user";
            const isError = message.role === "error";

            return (
              <div
                key={message.id}
                className={`flex w-full ${
                  isUser ? "justify-end" : "justify-start"
                }`}
              >
                <div
                  className={`max-w-[92%] rounded-xl px-3 py-2.5 ${
                    isUser
                      ? "bg-violet-600 text-white"
                      : isError
                        ? "border border-red-500/20 bg-red-500/10 text-red-300"
                        : "border border-zinc-800 bg-zinc-900 text-zinc-200"
                  }`}
                >
                  {!isUser && (
                    <div
                      className={`mb-1.5 text-[10px] font-semibold ${
                        isError ? "text-red-400" : "text-violet-300"
                      }`}
                    >
                      {isError ? "ERROR" : "FORGE AI"}
                    </div>
                  )}
                  {message.role !== "user" &&
                    message.activities &&
                    message.activities.length > 0 && (
                      <div className="mb-3 space-y-2 border-b border-zinc-700/70 pb-3">
                        <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                          Agent activity
                        </div>

                        {message.activities.map((activity) => (
                          <div
                            key={activity.id}
                            className="flex items-start gap-2.5 rounded-lg px-2 py-2 transition hover:bg-zinc-800/40"
                          >
                            {/* Status indicator */}
                            <div className="mt-0.5 shrink-0">
                              {activity.status === "completed" ? (
                                <span className="flex h-4 w-4 items-center justify-center rounded-full bg-emerald-500/10 text-xs text-emerald-400">
                                  ✓
                                </span>
                              ) : activity.status === "failed" ? (
                                <span className="flex h-4 w-4 items-center justify-center rounded-full bg-red-500/10 text-xs text-red-400">
                                  ✕
                                </span>
                              ) : (
                                <span className="mt-1 block h-2.5 w-2.5 animate-spin rounded-full border-2 border-violet-400 border-t-transparent" />
                              )}
                            </div>

                            {/* Activity title and summary */}
                            <div className="min-w-0 flex-1">
                              <div
                                className={`break-words text-xs font-medium ${
                                  activity.status === "failed"
                                    ? "text-red-300"
                                    : "text-zinc-200"
                                }`}
                              >
                                {activity.title}
                              </div>

                              {activity.message && (
                                <p
                                  className={`mt-1 whitespace-pre-wrap break-words text-[11px] leading-5 ${
                                    activity.status === "failed"
                                      ? "text-red-400/80"
                                      : "text-zinc-500"
                                  }`}
                                >
                                  {activity.message}
                                </p>
                              )}

                              {activity.status === "running" &&
                                !activity.message && (
                                  <p className="mt-1 text-[11px] text-violet-400">
                                    Working...
                                  </p>
                                )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  <div className="whitespace-pre-wrap break-words text-xs leading-6">
                    {message.content}
                  </div>
                </div>
              </div>
            );
          })
        )}

        {sending && (
          <div className="flex justify-start">
            <div className="rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-3">
              <div className="flex items-center gap-2 text-xs text-zinc-400">
                <span className="flex gap-1">
                  <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-violet-400" />
                  <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-violet-400 [animation-delay:120ms]" />
                  <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-violet-400 [animation-delay:240ms]" />
                </span>
                Forge AI is working on your project...
              </div>
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Input */}
      <div className="forge-ai-composer shrink-0 border-t border-zinc-800 p-3">
        <form onSubmit={handleSend}>
          <div className="rounded-xl border border-zinc-700 bg-zinc-900 transition focus-within:border-violet-500/60">
            <textarea
              ref={textareaRef}
              value={input}
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={handleKeyDown}
              disabled={sending || loadingHistory}
              rows={3}
              placeholder="Ask Forge AI anything..."
              className="max-h-36 min-h-[76px] w-full resize-none bg-transparent px-3 py-3 text-xs leading-5 text-zinc-200 outline-none placeholder:text-zinc-600 disabled:opacity-50"
            />

            <div className="flex items-center justify-between px-3 pb-2.5">
              <span className="text-[10px] text-zinc-600">
                Enter to send · Shift + Enter for newline
              </span>

              <button
                type="submit"
                disabled={!input.trim() || sending || loadingHistory}
                className="flex h-8 items-center gap-1.5 rounded-lg bg-violet-600 px-3 text-xs font-medium text-white transition hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {sending ? "Sending..." : "Send"}
                <span aria-hidden="true">↑</span>
              </button>
            </div>
          </div>
        </form>

        <p className="mt-2 text-center text-[10px] text-zinc-600">
          Forge AI can make changes to your project files.
        </p>
      </div>
    </aside>
  );
}
