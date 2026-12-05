import { Router } from "express";

import {
  createDirectory,
  deleteFile,
  listFiles,
  readFile,
  renameFile,
  writeFile,
} from "./workspace.service.js";

const router = Router();

router.get("/files", async (req, res, next) => {
  try {
    const directory =
      typeof req.query.path === "string" ? req.query.path : "root";

    const entries = await listFiles(directory);

    res.json({ entries });
  } catch (error) {
    next(error);
  }
});

router.get("/file", async (req, res, next) => {
  try {
    const filePath = String(req.query.path ?? "");
    const content = await readFile(filePath);

    res.type("application/octet-stream").send(content);
  } catch (error) {
    next(error);
  }
});

router.put("/file", async (req, res, next) => {
  try {
    const filePath = String(req.query.path ?? "");
    const content = req.body as Buffer;

    if (!Buffer.isBuffer(content)) {
      return res.status(400).json({
        error: "Expected binary file content",
      });
    }

    await writeFile(filePath, content);

    res.json({ success: true });
  } catch (error) {
    next(error);
  }
});

router.delete("/file", async (req, res, next) => {
  try {
    const filePath = String(req.query.path ?? "");

    await deleteFile(filePath);

    res.json({ success: true });
  } catch (error) {
    next(error);
  }
});

router.post("/directories", async (req, res, next) => {
  try {
    const { path } = req.body as { path?: string };

    if (!path) {
      return res.status(400).json({
        error: "Directory path is required",
      });
    }

    await createDirectory(path);

    res.status(201).json({ success: true });
  } catch (error) {
    next(error);
  }
});

router.post("/rename", async (req, res, next) => {
  try {
    const { oldPath, newPath } = req.body as {
      oldPath?: string;
      newPath?: string;
    };

    if (!oldPath || !newPath) {
      return res.status(400).json({
        error: "oldPath and newPath are required",
      });
    }

    await renameFile(oldPath, newPath);

    res.json({ success: true });
  } catch (error) {
    next(error);
  }
});

export default router;
