"use client";

import type { OpenFile } from "@/types/editor";
import FileIcon from "./file-icon";

interface FileTabsProps {
  files: OpenFile[];
  activeFileId: string | null;
  onSelect: (fileId: string) => void;
  onClose: (fileId: string) => void;
}

export default function FileTabs({
  files,
  activeFileId,
  onSelect,
  onClose,
}: FileTabsProps) {
  if (files.length === 0) return null;

  return (
    <div
      role="tablist"
      aria-label="Open files"
      className="forge-file-tabs flex h-10 w-full shrink-0 items-stretch overflow-x-auto overflow-y-hidden border-b border-zinc-800/80 bg-[#111318] scrollbar-none"
    >
      {files.map((file) => {
        const active = file.id === activeFileId;
        const fileName = file.path.split(/[\\/]/).pop() ?? file.path;

        return (
          <div
            key={file.id}
            className={`
              group relative flex h-full w-48 max-w-56 min-w-0 shrink-0
              items-center border-r border-zinc-800/70 transition-colors
              ${
                active
                  ? "bg-[#20232B] text-zinc-100"
                  : "bg-transparent text-zinc-500 hover:bg-zinc-800/50 hover:text-zinc-300"
              }
            `}
          >
            {active && (
              <div className="absolute inset-x-0 top-0 h-[2px] bg-amber-400" />
            )}

            <button
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onSelect(file.id)}
              title={file.path}
              className="flex h-full min-w-0 flex-1 items-center gap-2.5 pl-3 pr-1 text-left outline-none"
            >
              <FileIcon fileName={fileName} />

              <span
                className={`min-w-0 flex-1 truncate text-[12px] ${
                  active ? "font-medium" : "font-normal"
                }`}
              >
                {fileName}
              </span>
            </button>

            <div className="mr-2 flex h-6 w-6 shrink-0 items-center justify-center">
              {file.dirty ? (
                <>
                  <span className="h-2 w-2 rounded-full bg-amber-400 group-hover:hidden" />
                  <button
                    type="button"
                    onClick={() => onClose(file.id)}
                    aria-label={`Close ${fileName}`}
                    className="hidden h-5 w-5 items-center justify-center rounded text-zinc-400 hover:bg-zinc-700 hover:text-white group-hover:flex"
                  >
                    ×
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => onClose(file.id)}
                  aria-label={`Close ${fileName}`}
                  className="flex h-5 w-5 items-center justify-center rounded text-zinc-500 opacity-0 transition-opacity hover:bg-zinc-700 hover:text-white group-hover:opacity-100 focus:opacity-100"
                >
                  ×
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
