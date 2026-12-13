import pty from "node-pty";
import { workspaceSessionManager } from "../workspace/workspace-session.manager.js";
import { executionManager } from "../execution/execution-manager.js";

export async function createTerminal(
  userId: string,
  projectId: string,
  onData: (data: string) => void,
  onExit: (exitCode: number) => void,
) {
  const session = await workspaceSessionManager.getOrCreate(userId, projectId);

  const workspacePath = session.workspacePath;

  const environment = await executionManager.getOrCreate(
    projectId,
    workspacePath,
  );

  if (!(await environment.isRunning())) {
    throw new Error("Execution environment is not running");
  }

  const runtime = environment.getRuntimeIdentity();

  console.log(
    `[terminal] Starting terminal using ${runtime?.provider ?? "unknown"} runtime`,
  );

  const terminal = await environment.openTerminal({
    cwd: "/workspace",
    cols: 120,
    rows: 30,
    onData,
    onExit,
  });

  return {
    write(data: string) {
      terminal.write(data);
    },

    resize(cols: number, rows: number) {
      terminal.resize(cols, rows);
    },

    kill() {
      terminal.kill();
    },

    workspacePath,
    runtime,
  };
}
