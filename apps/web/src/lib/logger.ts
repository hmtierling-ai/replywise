import "server-only";
import { createLogger, type Logger } from "@replywise/observability";

const LEVELS = new Set(["fatal", "error", "warn", "info", "debug", "trace"]);
const globalForLogger = globalThis as unknown as { replywiseLogger?: Logger };

/**
 * One pino logger per process, with the worker's redaction rules (spec M7a §4). Pass ids, fixed
 * codes and errorFields(error) only: never bodies, recipients, tokens or search text.
 */
export function getLogger(): Logger {
  const level = process.env.LOG_LEVEL;
  globalForLogger.replywiseLogger ??= createLogger({
    name: "web",
    level: level && LEVELS.has(level) ? level : "info",
  });
  return globalForLogger.replywiseLogger;
}
