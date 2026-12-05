"use client";

import { useState } from "react";

import type { FileTreeNode } from "@/types/file-tree";
import FileIcon from "./file-icon";

interface FileTreeNodeProps {
  node: FileTreeNode;
  depth: number;
  selectedFileId: string | null;
  onSelectFile: (fileId: string) => void;
  onContextMenu: (event: React.MouseEvent, node: FileTreeNode) => void;
}

export default function FileTreeNodeComponent({
  node,
  depth,
  selectedFileId,
  onSelectFile,
  onContextMenu,
}: FileTreeNodeProps) {
  const [expanded, setExpanded] = useState(true);

  const paddingLeft = 8 + depth * 14;

  if (node.type === "folder") {
    return (
      <div>
        <button
          type="button"
          onClick={() => setExpanded((value) => !value)}
          onContextMenu={(event) => {
            event.preventDefault();
            onContextMenu(event, node);
          }}
          className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs text-zinc-400 transition-colors hover:bg-white/[0.045] hover:text-zinc-100"
          style={{ paddingLeft }}
          aria-expanded={expanded}
        >
          <span className="w-3 shrink-0 text-[9px] text-zinc-600">
            {expanded ? "▼" : "▶"}
          </span>

          <FileIcon fileName={node.name} isFolder expanded={expanded} />

          <span className="truncate">{node.name}</span>
        </button>

        {expanded &&
          node.children.map((child) => (
            <FileTreeNodeComponent
              key={child.path}
              node={child}
              depth={depth + 1}
              selectedFileId={selectedFileId}
              onSelectFile={onSelectFile}
              onContextMenu={onContextMenu}
            />
          ))}
      </div>
    );
  }

  const selected = node.file?.id === selectedFileId;

  return (
    <button
      type="button"
      onClick={() => {
        if (node.file) {
          onSelectFile(node.file.id);
        }
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        onContextMenu(event, node);
      }}
      className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors ${
        selected
          ? "border border-amber-500/15 bg-amber-500/[0.09] text-amber-200"
          : "border border-transparent text-zinc-400 hover:bg-white/[0.045] hover:text-zinc-100"
      }`}
      style={{ paddingLeft: paddingLeft + 15 }}
      title={node.path}
    >
      <FileIcon fileName={node.name} />

      <span className="truncate">{node.name}</span>
    </button>
  );
}
