"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  getProjectFile,
  getProjectFiles,
  updateProjectFile,
} from "@/lib/files";
import WorkspaceHeader from "./workspace-header";
import FileExplorer from "./file-explorer";
import CodeEditor from "./code-editor";
import { OpenFile } from "@/types/editor";
import FileTabs from "./file-tabs";
import Terminal from "./terminal";
import PreviewPanel from "./preview-panel";
import AIChatPanel from "./ai-chat-panel";
import { WorkspaceEvent } from "@/hooks/use-workspace-events";
import type { FileGenerationEvent } from "@/lib/agent";

interface WorkspaceProps {
  projectId: string;
}

type MainView = "code" | "preview";

export default function Workspace({ projectId }: WorkspaceProps) {
  const generationTabIds = useRef(new Map<string, string>());
  const [loadingFile, setLoadingFile] = useState(false);
  const [saving, setSaving] = useState(false);
  const [openFiles, setOpenFiles] = useState<OpenFile[]>([]);
  const [activeFileId, setActiveFileId] = useState<string | null>(null);

  const [mainView, setMainView] = useState<MainView>("code");
  const [terminalOpen, setTerminalOpen] = useState(true);
  const [aiOpen, setAiOpen] = useState(false);

  const activeFile = openFiles.find((file) => file.id === activeFileId) ?? null;

  async function handleSelectFile(fileId: string) {
    const existing = openFiles.find((file) => file.id === fileId);

    if (existing) {
      setActiveFileId(fileId);
      setMainView("code");
      return;
    }

    try {
      setLoadingFile(true);

      const file = await getProjectFile(projectId, fileId);

      const newFile: OpenFile = {
        id: file.id,
        projectId: file.projectId,
        path: file.path,
        content: file.content,
        version: file.currentVersion.version,
        dirty: false,
      };

      setOpenFiles((current) => [...current, newFile]);
      setActiveFileId(file.id);
      setMainView("code");
    } catch (error) {
      console.error("Failed to open file:", error);
    } finally {
      setLoadingFile(false);
    }
  }

  const handleSave = useCallback(async () => {
    if (!activeFile || !activeFile.dirty || saving) {
      return;
    }

    try {
      setSaving(true);

      const updatedFile = await updateProjectFile(
        projectId,
        activeFile.id,
        activeFile.content,
      );

      setOpenFiles((current) =>
        current.map((file) =>
          file.id === activeFile.id
            ? {
                ...file,
                version: updatedFile.currentVersion.version,
                dirty: false,
              }
            : file,
        ),
      );
    } catch (error) {
      console.error("Failed to save file:", error);
    } finally {
      setSaving(false);
    }
  }, [activeFile, projectId, saving]);

  function handleCloseFile(fileId: string) {
    const file = openFiles.find((item) => item.id === fileId);

    if (!file) return;

    if (
      file.dirty &&
      !window.confirm(`${file.path} has unsaved changes. Close anyway?`)
    ) {
      return;
    }

    const remaining = openFiles.filter((item) => item.id !== fileId);
    setOpenFiles(remaining);

    if (activeFileId === fileId) {
      const index = openFiles.findIndex((item) => item.id === fileId);
      const nextFile =
        remaining[index] ?? remaining[remaining.length - 1] ?? null;

      setActiveFileId(nextFile?.id ?? null);
    }
  }

  function handleFileDeleted(fileId: string) {
    setOpenFiles((files) => {
      const index = files.findIndex((file) => file.id === fileId);

      if (index === -1) return files;

      const remaining = files.filter((file) => file.id !== fileId);

      if (activeFileId === fileId) {
        const nextFile =
          remaining[index] ?? remaining[index - 1] ?? remaining[0] ?? null;

        setActiveFileId(nextFile?.id ?? null);
      }

      return remaining;
    });
  }

  function handleFileRenamed(fileId: string, newPath: string) {
    setOpenFiles((files) =>
      files.map((file) =>
        file.id === fileId ? { ...file, path: newPath } : file,
      ),
    );
  }

  function handleEditorChange(value: string) {
    if (!activeFileId) return;

    setOpenFiles((files) =>
      files.map((file) =>
        file.id === activeFileId
          ? { ...file, content: value, dirty: true }
          : file,
      ),
    );
  }

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        void handleSave();
      }
    }

    window.addEventListener("keydown", onKeyDown);

    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleSave]);

  const handleWorkspaceEvent = useCallback(
    async (event: WorkspaceEvent) => {
      if (event.type !== "file.updated" || !event.path) {
        return;
      }

      try {
        const projectFiles = await getProjectFiles(projectId);

        const matchingFile = projectFiles.find(
          (file) => file.path === event.path,
        );

        if (!matchingFile) {
          return;
        }

        const updatedFile = await getProjectFile(projectId, matchingFile.id);

        setOpenFiles((current) =>
          current.map((openFile) => {
            if (openFile.id !== updatedFile.id || openFile.dirty) {
              return openFile;
            }

            return {
              ...openFile,
              path: updatedFile.path,
              content: updatedFile.content,
              version: updatedFile.currentVersion.version,
            };
          }),
        );
      } catch (error) {
        console.error(
          "Failed to refresh open file after workspace event:",
          error,
        );
      }
    },
    [projectId],
  );

  // const handleFileGeneration = useCallback(
  //   async (event: FileGenerationEvent) => {
  //     const temporaryId = `generating:${event.toolId}`;

  //     if (event.type === "started") {
  //       setMainView("code");

  //       setOpenFiles((current) => {
  //         const existing = current.find((file) => file.path === event.filePath);

  //         if (existing) {
  //           setActiveFileId(existing.id);

  //           return current.map((file) =>
  //             file.id === existing.id
  //               ? {
  //                   ...file,
  //                   content: "",
  //                   dirty: true,
  //                   generating: true,
  //                   generationError: undefined,
  //                 }
  //               : file,
  //           );
  //         }

  //         const newFile: OpenFile = {
  //           id: temporaryId,
  //           projectId,
  //           path: event.filePath,
  //           content: "",
  //           version: 0,
  //           dirty: true,
  //           generating: true,
  //           temporary: true,
  //         };

  //         setActiveFileId(temporaryId);

  //         return [...current, newFile];
  //       });

  //       return;
  //     }

  //     if (event.type === "delta") {
  //       setOpenFiles((current) =>
  //         current.map((file) =>
  //           file.id === temporaryId
  //             ? {
  //                 ...file,
  //                 content: file.content + (event.content ?? ""),
  //               }
  //             : file,
  //         ),
  //       );

  //       return;
  //     }

  //     if (event.type === "failed") {
  //       setOpenFiles((current) =>
  //         current.map((file) =>
  //           file.id === temporaryId
  //             ? {
  //                 ...file,
  //                 generating: false,
  //                 generationError: event.message ?? "Generation failed",
  //               }
  //             : file,
  //         ),
  //       );

  //       return;
  //     }

  //     if (event.type === "completed") {
  //       try {
  //         const projectFiles = await getProjectFiles(projectId);

  //         const matchingFile = projectFiles.find(
  //           (file) => file.path === event.filePath,
  //         );

  //         if (!matchingFile) {
  //           throw new Error(
  //             `Generated file was not found after saving: ${event.filePath}`,
  //           );
  //         }

  //         const savedFile = await getProjectFile(projectId, matchingFile.id);

  //         setOpenFiles((current) => {
  //           const withoutTemporary = current.filter(
  //             (file) => file.id !== temporaryId,
  //           );

  //           const existingIndex = withoutTemporary.findIndex(
  //             (file) => file.id === savedFile.id,
  //           );

  //           const reconciledFile: OpenFile = {
  //             id: savedFile.id,
  //             projectId: savedFile.projectId,
  //             path: savedFile.path,
  //             content: savedFile.content,
  //             version: savedFile.currentVersion.version,
  //             dirty: false,
  //             generating: false,
  //           };

  //           if (existingIndex !== -1) {
  //             return withoutTemporary.map((file) =>
  //               file.id === savedFile.id ? reconciledFile : file,
  //             );
  //           }

  //           return [...withoutTemporary, reconciledFile];
  //         });

  //         setActiveFileId(savedFile.id);
  //       } catch (error) {
  //         console.error("Failed to reconcile generated file:", error);

  //         setOpenFiles((current) =>
  //           current.map((file) =>
  //             file.id === temporaryId
  //               ? {
  //                   ...file,
  //                   generating: false,
  //                   generationError:
  //                     error instanceof Error
  //                       ? error.message
  //                       : "Failed to load saved file",
  //                 }
  //               : file,
  //           ),
  //         );
  //       }
  //     }
  //   },
  //   [projectId],
  // );

  const handleFileGeneration = useCallback(
    async (event: FileGenerationEvent) => {
      const temporaryId = `generating:${event.toolId}`;

      if (event.type === "started") {
        setMainView("code");

        const existing = openFiles.find(
          (file) => file.path === event.filePath && !file.dirty,
        );

        const tabId = existing?.id ?? temporaryId;

        generationTabIds.current.set(event.toolId, tabId);
        setActiveFileId(tabId);

        setOpenFiles((current) => {
          const existingTab = current.some((file) => file.id === tabId);

          if (existingTab) {
            return current.map((file) =>
              file.id === tabId
                ? {
                    ...file,
                    content: "",
                    dirty: true,
                    generating: true,
                    generationError: undefined,
                  }
                : file,
            );
          }

          return [
            ...current,
            {
              id: tabId,
              projectId,
              path: event.filePath,
              content: "",
              version: 0,
              dirty: true,
              generating: true,
              temporary: true,
            },
          ];
        });

        return;
      }

      const tabId = generationTabIds.current.get(event.toolId) ?? temporaryId;

      if (event.type === "delta") {
        setOpenFiles((current) =>
          current.map((file) =>
            file.id === tabId
              ? {
                  ...file,
                  content: file.content + (event.content ?? ""),
                }
              : file,
          ),
        );

        return;
      }

      if (event.type === "failed") {
        generationTabIds.current.delete(event.toolId);

        setOpenFiles((current) =>
          current.map((file) =>
            file.id === tabId
              ? {
                  ...file,
                  generating: false,
                  generationError: event.message ?? "Generation failed",
                }
              : file,
          ),
        );

        return;
      }

      if (event.type === "completed") {
        try {
          const projectFiles = await getProjectFiles(projectId);

          const matchingFile = projectFiles.find(
            (file) => file.path === event.filePath,
          );

          if (!matchingFile) {
            throw new Error(`Saved file not found: ${event.filePath}`);
          }

          const savedFile = await getProjectFile(projectId, matchingFile.id);

          setOpenFiles((current) => {
            const withoutTemporary = current.filter(
              (file) => file.id !== tabId && file.id !== savedFile.id,
            );

            return [
              ...withoutTemporary,
              {
                id: savedFile.id,
                projectId: savedFile.projectId,
                path: savedFile.path,
                content: savedFile.content,
                version: savedFile.currentVersion.version,
                dirty: false,
                generating: false,
              },
            ];
          });

          setActiveFileId(savedFile.id);
        } catch (error) {
          setOpenFiles((current) =>
            current.map((file) =>
              file.id === tabId
                ? {
                    ...file,
                    generating: false,
                    generationError:
                      error instanceof Error
                        ? error.message
                        : "Failed to load saved file",
                  }
                : file,
            ),
          );

          console.error("Generated file reconciliation failed:", error);
        } finally {
          generationTabIds.current.delete(event.toolId);
        }
      }
    },
    [openFiles, projectId],
  );
  return (
    <div className="forge-workspace flex h-dvh flex-col overflow-hidden bg-zinc-950 text-zinc-100">
      <WorkspaceHeader
        mainView={mainView}
        onMainViewChange={setMainView}
        onSave={() => void handleSave()}
        saving={saving}
        canSave={Boolean(activeFile?.dirty)}
        aiOpen={aiOpen}
        onToggleAi={() => setAiOpen((open) => !open)}
      />

      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* File explorer */}
        <aside className="w-56 shrink-0 overflow-hidden border-r border-zinc-800">
          <FileExplorer
            projectId={projectId}
            selectedFileId={activeFileId}
            onSelectFile={handleSelectFile}
            onFileDeleted={handleFileDeleted}
            onFileRenamed={handleFileRenamed}
            onWorkspaceEvent={handleWorkspaceEvent}
          />
        </aside>

        {/* Main workspace: editor OR preview */}
        <main className="forge-main flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          {mainView === "preview" ? (
            <section className="min-h-0 min-w-0 flex-1 overflow-auto hide-scrollbar">
              <PreviewPanel projectId={projectId} />
            </section>
          ) : (
            <>
              <FileTabs
                files={openFiles}
                activeFileId={activeFileId}
                onSelect={setActiveFileId}
                onClose={handleCloseFile}
              />

              <section className="relative min-h-0 min-w-0 flex-1 overflow-hidden">
                {loadingFile ? (
                  <div className="flex h-full items-center justify-center text-sm text-zinc-500">
                    Loading file...
                  </div>
                ) : activeFile ? (
                  <div className="flex h-full min-h-0 flex-col">
                    {/* Editor toolbar */}
                    <div className="flex h-10 shrink-0 items-center justify-between border-b border-zinc-800 bg-zinc-950 px-4">
                      <div className="flex min-w-0 items-center gap-3 overflow-hidden text-sm text-zinc-400">
                        <span className="truncate">{activeFile.path}</span>

                        {activeFile.generating ? (
                          <span className="flex shrink-0 items-center gap-1.5 text-xs text-emerald-400">
                            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
                            Generating code...
                          </span>
                        ) : activeFile.generationError ? (
                          <span className="shrink-0 text-xs text-red-400">
                            Generation incomplete
                          </span>
                        ) : activeFile.dirty ? (
                          <span className="shrink-0 text-xs text-amber-400">
                            Unsaved
                          </span>
                        ) : null}

                        <span className="shrink-0 text-xs text-zinc-600">
                          v{activeFile.version}
                        </span>
                      </div>

                      <button
                        onClick={() => void handleSave()}
                        disabled={
                          !activeFile.dirty ||
                          saving ||
                          activeFile.generating ||
                          activeFile.temporary
                        }
                        className="ml-3 shrink-0 rounded-md bg-zinc-800 px-3 py-1.5 text-xs text-zinc-200 transition hover:bg-zinc-700 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        {saving ? "Saving..." : "Save"}
                      </button>
                    </div>

                    {/* Monaco editor */}
                    <div className="min-h-0 flex-1 overflow-hidden">
                      <CodeEditor
                        value={activeFile.content}
                        language="typescript"
                        onChange={handleEditorChange}
                      />
                    </div>
                  </div>
                ) : (
                  <div className="flex h-full items-center justify-center text-sm text-zinc-600">
                    Select a file to start editing
                  </div>
                )}
              </section>
            </>
          )}

          {/* Collapsible terminal */}
          <section
            className={`shrink-0 border-t border-zinc-800 bg-zinc-950 ${
              terminalOpen ? "h-48" : "h-10"
            }`}
          >
            <div className="flex h-10 items-center justify-between border-b border-zinc-800 px-3">
              <button
                onClick={() => setTerminalOpen((open) => !open)}
                aria-expanded={terminalOpen}
                className="flex items-center gap-2 text-xs font-medium text-zinc-300 hover:text-white"
              >
                <span className="text-zinc-500">
                  {terminalOpen ? "⌄" : "›"}
                </span>
                Terminal
              </button>

              <button
                onClick={() => setTerminalOpen((open) => !open)}
                className="rounded px-2 py-1 text-xs text-zinc-500 hover:bg-zinc-800 hover:text-white"
                aria-label={
                  terminalOpen ? "Collapse terminal" : "Expand terminal"
                }
              >
                {terminalOpen ? "Collapse" : "Expand"}
              </button>
            </div>

            {terminalOpen && (
              <div className="h-[calc(100%-2.5rem)] min-h-0 overflow-hidden">
                <Terminal projectId={projectId} />
              </div>
            )}
          </section>
        </main>

        {/* AI assistant: only takes space when opened */}
        {aiOpen && (
          <AIChatPanel
            projectId={projectId}
            isOpen={aiOpen}
            onClose={() => setAiOpen(false)}
            onFileGeneration={handleFileGeneration}
          />
        )}
      </div>
    </div>
  );
}
