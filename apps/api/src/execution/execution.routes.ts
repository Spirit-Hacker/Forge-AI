import { Router } from "express";
import { db } from "@forge/db";

import { authMiddleware } from "../auth/auth.middleware.js";
import { AppError } from "../errors/app-error.js";
import { executionManager } from "./execution-manager.js";
import { provisionProjectRuntime } from "./project-runtime.service.js";

const router = Router();

router.use(authMiddleware);

async function assertProjectOwnership(userId: string, projectId: string) {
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
}

router.post("/:projectId/start", async (req, res, next) => {
  try {
    const userId = req.user!.id;
    const { projectId } = req.params;

    await assertProjectOwnership(userId, projectId);

    const environment = await executionManager.getOrCreate(projectId);

    res.json({
      projectId,
      runtime: environment.getRuntimeIdentity(),
      running: await environment.isRunning(),
    });
  } catch (error) {
    next(error);
  }
});

router.post("/:projectId/exec", async (req, res, next) => {
  try {
    const userId = req.user!.id;
    const { projectId } = req.params;

    await assertProjectOwnership(userId, projectId);

    const command = req.body?.command;

    if (typeof command !== "string" || !command.trim()) {
      return res.status(400).json({
        message: "command is required",
      });
    }

    const environment = await executionManager.getOrCreate(projectId);

    const result = await environment.exec(command);

    return res.json(result);
  } catch (error) {
    next(error);
  }
});

router.delete("/:projectId", async (req, res, next) => {
  try {
    const userId = req.user!.id;
    const { projectId } = req.params;

    await assertProjectOwnership(userId, projectId);

    await executionManager.close(projectId);

    return res.json({
      success: true,
    });
  } catch (error) {
    next(error);
  }
});

router.post("/:projectId/provision", async (req, res, next) => {
  try {
    const userId = req.user!.id;
    const { projectId } = req.params;

    await assertProjectOwnership(userId, projectId);

    const runtime = await provisionProjectRuntime(userId, projectId);

    return res.json({
      projectId,
      provider: runtime.provider,
      status: runtime.status,
      namespace: runtime.namespace,
      podName: runtime.podName,
      readyAt: runtime.readyAt,
    });
  } catch (error) {
    next(error);
  }
});

export default router;
