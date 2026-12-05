"use client";

interface FileIconProps {
  fileName: string;
  isFolder?: boolean;
  expanded?: boolean;
  className?: string;
}

type FileIconConfig = {
  label: string;
  color: string;
};

const FILE_ICONS: Record<string, FileIconConfig> = {
  tsx: { label: "TSX", color: "#60A5FA" },
  ts: { label: "TS", color: "#60A5FA" },
  jsx: { label: "JSX", color: "#E8C35B" },
  js: { label: "JS", color: "#E8C35B" },

  json: { label: "{}", color: "#E8B86D" },
  jsonc: { label: "{}", color: "#E8B86D" },

  css: { label: "#", color: "#9B8AEF" },
  scss: { label: "#", color: "#C586C0" },
  less: { label: "#", color: "#9B8AEF" },

  html: { label: "5", color: "#E58A52" },
  svg: { label: "◇", color: "#E8B86D" },

  md: { label: "M", color: "#9CA3AF" },
  mdx: { label: "M", color: "#9CA3AF" },

  py: { label: "Py", color: "#73A9D8" },
  sql: { label: "DB", color: "#D6B46A" },

  yml: { label: "Y", color: "#CB8CDE" },
  yaml: { label: "Y", color: "#CB8CDE" },

  sh: { label: "$", color: "#86B98C" },
  bash: { label: "$", color: "#86B98C" },

  prisma: { label: "P", color: "#8B9BEA" },

  png: { label: "IMG", color: "#75BFA0" },
  jpg: { label: "IMG", color: "#75BFA0" },
  jpeg: { label: "IMG", color: "#75BFA0" },
  webp: { label: "IMG", color: "#75BFA0" },

  lock: { label: "L", color: "#A1A1AA" },
  env: { label: "ENV", color: "#D6B46A" },
};

const SPECIAL_FILES: Record<string, FileIconConfig> = {
  "package.json": { label: "{}", color: "#E8B86D" },
  "tsconfig.json": { label: "TS", color: "#60A5FA" },
  "next.config.js": { label: "N", color: "#D4D4D8" },
  "next.config.ts": { label: "N", color: "#D4D4D8" },
  "vite.config.ts": { label: "V", color: "#A78BFA" },
  dockerfile: { label: "D", color: "#60A5FA" },
  makefile: { label: "M", color: "#A1A1AA" },
  ".gitignore": { label: "G", color: "#F08D75" },
  ".env": { label: "ENV", color: "#D6B46A" },
  "pnpm-lock.yaml": { label: "P", color: "#F0A35E" },
  "package-lock.json": { label: "{}", color: "#E8B86D" },
  "yarn.lock": { label: "Y", color: "#60A5FA" },
  "bun.lockb": { label: "B", color: "#E8B86D" },
  ".prettierrc": { label: "P", color: "#A78BFA" },
  "eslint.config.js": { label: "E", color: "#A78BFA" },
};

export default function FileIcon({
  fileName,
  isFolder = false,
  expanded = false,
  className = "",
}: FileIconProps) {
  if (isFolder) {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        className={`h-4 w-4 shrink-0 ${className}`}
        aria-hidden="true"
      >
        {expanded ? (
          <path
            d="M3 7.5A2.5 2.5 0 0 1 5.5 5H10l2 2h6.5A2.5 2.5 0 0 1 21 9.5v7a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 16.5v-9Z"
            fill="#D6A34A"
            fillOpacity="0.2"
            stroke="#D6A34A"
            strokeWidth="1.5"
          />
        ) : (
          <path
            d="M3 6.5A1.5 1.5 0 0 1 4.5 5H10l2 2h7.5A1.5 1.5 0 0 1 21 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5v-11Z"
            fill="#D6A34A"
            fillOpacity="0.12"
            stroke="#D6A34A"
            strokeWidth="1.5"
          />
        )}
      </svg>
    );
  }

  const name = fileName.toLowerCase();

  const config = SPECIAL_FILES[name] ??
    FILE_ICONS[name.split(".").pop() ?? ""] ?? { label: "F", color: "#A1A1AA" };

  return (
    <span
      className={`flex h-4 w-5 shrink-0 items-center justify-center rounded-[3px] text-[8px] font-bold leading-none ${className}`}
      style={{
        color: config.color,
        backgroundColor: `${config.color}18`,
      }}
      aria-hidden="true"
    >
      {config.label}
    </span>
  );
}
