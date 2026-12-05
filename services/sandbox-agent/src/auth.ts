import crypto from "node:crypto";
import type { Request, Response, NextFunction } from "express";

import { config } from "./config.js";

export function internalAuth(req: Request, res: Response, next: NextFunction) {
  const supplied = req.header("x-forge-internal-secret");

  if (!supplied) {
    return res.status(401).json({
      error: "Unauthorized",
    });
  }

  const expectedBuffer = Buffer.from(config.internalSecret);
  const suppliedBuffer = Buffer.from(supplied);

  if (
    expectedBuffer.length !== suppliedBuffer.length ||
    !crypto.timingSafeEqual(expectedBuffer, suppliedBuffer)
  ) {
    return res.status(401).json({
      error: "Unauthorized",
    });
  }

  next();
}
