/**
 * The only error fields web code may log (spec M7a §4): the class name and, for database errors,
 * the SQLSTATE from `cause.code`. Never `message` or `stack`, which can echo query parameters,
 * addresses, bodies or tokens.
 */
export function errorFields(error: unknown): { name: string; code?: string } {
  const name = error instanceof Error ? error.name : typeof error;
  const cause =
    error instanceof Error ? (error.cause as { code?: unknown } | undefined) : undefined;
  return typeof cause?.code === "string" ? { name, code: cause.code } : { name };
}
