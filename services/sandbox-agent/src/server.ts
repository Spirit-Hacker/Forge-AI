import app from "./app.js";
import { config } from "./config.js";

const server = app.listen(config.port, "0.0.0.0", () => {
  console.log(`[sandbox-agent] Listening on port ${config.port}`);

  console.log(`[sandbox-agent] Workspace root: ${config.workspaceRoot}`);
});

function shutdown(signal: string) {
  console.log(`[sandbox-agent] Received ${signal}`);

  server.close((error) => {
    if (error) {
      console.error("[sandbox-agent] Shutdown failed", error);
      process.exit(1);
    }

    process.exit(0);
  });
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
