import express from "express";

import { internalAuth } from "./auth.js";
import workspaceRoutes from "./workspace/workspace.routes.js";
import { config } from "./config.js";

const app = express();

app.disable("x-powered-by");

app.get("/health", (_req, res) => {
  res.json({
    status: "ok",
    service: "forge-sandbox-agent",
  });
});

// Binary file uploads should not pass through JSON parsing.
app.use(express.json({ limit: "1mb" }));

app.use(internalAuth);

app.use(
  "/workspace",
  express.raw({
    type: "application/octet-stream",
    limit: config.maxFileSizeBytes,
  }),
  workspaceRoutes,
);

app.use(
  (
    error: unknown,
    _req: express.Request,
    res: express.Response,
    _next: express.NextFunction,
  ) => {
    const message =
      error instanceof Error ? error.message : "Internal server error";

    const status =
      message.includes("required") ||
      message.includes("Invalid") ||
      message.includes("not allowed") ||
      message.includes("escapes workspace")
        ? 400
        : message.includes("not found") ||
            (error as NodeJS.ErrnoException)?.code === "ENOENT"
          ? 404
          : 500;

    if (status === 500) {
      console.error("[sandbox-agent]", error);
    }

    res.status(status).json({
      error: status === 500 ? "Internal server error" : message,
    });
  },
);

export default app;
