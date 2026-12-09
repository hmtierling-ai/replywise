import { z } from "zod";

const KEK_LIST = /^[\w-]+:[A-Za-z0-9+/]+=*(,[\w-]+:[A-Za-z0-9+/]+=*)*$/;

export const baseEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.url(),
  REDIS_URL: z.url(),
  LOCAL_KEKS: z.string().regex(KEK_LIST, "expected id:base64[,id:base64...]"),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace"]).default("info"),
  GMAIL_CLIENT_ID: z.string().min(1).optional(),
  GMAIL_CLIENT_SECRET: z.string().min(1).optional(),
  OUTLOOK_CLIENT_ID: z.string().min(1).optional(),
  OUTLOOK_CLIENT_SECRET: z.string().min(1).optional(),
});

export const workerEnvSchema = baseEnvSchema;

export const webEnvSchema = baseEnvSchema.extend({
  APP_URL: z.url(),
  BETTER_AUTH_SECRET: z.string().min(32),
  GOOGLE_CLIENT_ID: z.string().min(1).optional(),
  GOOGLE_CLIENT_SECRET: z.string().min(1).optional(),
  /** "false" closes account creation (production, after the owner signed up). Unset = allowed. */
  ALLOW_SIGNUP: z
    .enum(["true", "false"])
    .default("true")
    .transform((value) => value === "true"),
  /**
   * Lowercase name of the one header the hosting proxy always overwrites with the client IP
   * (spec M7a §3.2), e.g. x-real-ip. Unset (local dev): no IP is read from request headers.
   */
  CLIENT_IP_HEADER: z
    .string()
    .regex(/^[a-z0-9-]+$/, "expected a lowercase header name")
    .optional(),
  /** e2e only: a loopback origin standing in for gmail.googleapis.com. Never another host. */
  E2E_FAKE_GMAIL_URL: z
    .url()
    .refine(
      (value) => ["localhost", "127.0.0.1"].includes(new URL(value).hostname),
      "must be a loopback URL",
    )
    .optional(),
});

export type WorkerEnv = z.output<typeof workerEnvSchema>;
export type WebEnv = z.output<typeof webEnvSchema>;

export class EnvValidationError extends Error {
  constructor(readonly invalidKeys: string[]) {
    super(`Invalid or missing environment variables: ${invalidKeys.join(", ")}`);
    this.name = "EnvValidationError";
  }
}

export function parseEnv<S extends z.ZodType>(
  schema: S,
  source: Record<string, string | undefined>,
): z.output<S> {
  const cleaned = Object.fromEntries(
    Object.entries(source).filter(([, value]) => value !== undefined && value !== ""),
  );
  const result = schema.safeParse(cleaned);
  if (!result.success) {
    const keys = new Set(result.error.issues.map((issue) => String(issue.path[0] ?? "(root)")));
    throw new EnvValidationError([...keys].sort());
  }
  return result.data;
}
