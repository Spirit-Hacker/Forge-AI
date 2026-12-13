import "dotenv/config";
import { z } from "zod";

const envSchema = z.object({
  PORT: z.coerce.number().default(4000),

  DATABASE_URL: z.string().min(1),

  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),

  ACCESS_TOKEN_SECRET: z.string().min(32),

  ACCESS_TOKEN_EXPIRES_IN: z.string().default("1d"),

  AWS_REGION: z.string().min(1),
  AWS_S3_BUCKET: z.string().min(1),

  AWS_ACCESS_KEY_ID: z.string().min(1),
  AWS_SECRET_ACCESS_KEY: z.string().min(1),

  AGENT_WORKER_URL: z.string().url().default("http://localhost:4001"),
  AGENT_WORKER_SECRET: z.string().min(32),

  SANDBOX_INTERNAL_SECRET: z.string().min(32),
  SANDBOX_BASE_URL: z.string().url().default("http://localhost:4003"),
  SANDBOX_REQUEST_TIMEOUT_MS: z.coerce.number().int().positive().default(30000),
  EXECUTION_PROVIDER: z.enum(["docker", "kubernetes"]).default("docker"),

  KUBERNETES_SANDBOX_NAMESPACE: z.string().default("forge-sandboxes"),

  KUBERNETES_RUNTIME_IMAGE: z
    .string()
    .default("your-ecr-registry/forge-runtime:latest"),

  KUBERNETES_SANDBOX_AGENT_IMAGE: z
    .string()
    .default("your-ecr-registry/forge-sandbox-agent:latest"),

  KUBERNETES_RUNTIME_CLASS: z.string().default("gvisor"),

  KUBERNETES_SANDBOX_NODE_SELECTOR: z
    .string()
    .default("forge.dev/pool=sandbox"),

  KUBERNETES_SANDBOX_TOLERATION_KEY: z.string().default("forge.dev/sandbox"),
});

export const env = envSchema.parse(process.env);
