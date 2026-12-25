import { db } from "@forge/db";
import { AppError } from "../errors/app-error.js";
import { executionManager } from "../execution/execution-manager.js";

export async function createTerminal(
  userId: string,
  projectId: string,
  onData: (data: string) => void,
  onExit: (exitCode: number) => void,
) {
  const project = await db.project.findFirst({
    where: {
      id: projectId,
      userId,
    },
    select: {
      id: true,
    },
  });

  if (!project) {
    throw new AppError(404, "Project not found");
  }

  const environment = await executionManager.getOrCreate(projectId);

  if (!(await environment.isRunning())) {
    throw new AppError(503, "Project runtime is not running");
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

    runtime,
  };
}
