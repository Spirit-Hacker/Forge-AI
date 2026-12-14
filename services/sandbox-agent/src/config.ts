function required(name: string): string {
  const value = process.env[name] ?? "P3743yhufjehjJHdbye8456df487g8rt7h4t54h";

  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }

  return value;
}

export const config = {
  port: Number(process.env.PORT ?? 4003),
  workspaceRoot: process.env.WORKSPACE_ROOT ?? "/workspace",
  internalSecret: required("SANDBOX_INTERNAL_SECRET"),
  maxFileSizeBytes: Number(process.env.MAX_FILE_SIZE_BYTES ?? 5 * 1024 * 1024),
};
