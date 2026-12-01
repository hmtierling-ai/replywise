import type { RequestContext } from "@replywise/mailbox";

const MAX_IP_LENGTH = 64;

/**
 * Client IP from the one header the hosting proxy overwrites (CLIENT_IP_HEADER, spec M7a §3.2).
 * Without it nothing is read: x-forwarded-for is set by clients and never trusted on its own.
 * A comma-separated value means the proxy appended rather than overwrote, so it is refused.
 */
export function clientIp(headers: Headers, clientIpHeader: string | undefined): string | null {
  if (!clientIpHeader) return null;
  const value = headers.get(clientIpHeader)?.trim();
  if (!value || value.includes(",")) return null;
  return value.slice(0, MAX_IP_LENGTH);
}

/** Audit context from request headers. */
export function requestContext(
  headers: Headers,
  clientIpHeader: string | undefined,
): RequestContext {
  return {
    ip: clientIp(headers, clientIpHeader),
    userAgent: headers.get("user-agent")?.slice(0, 300) ?? null,
  };
}

/**
 * Better Auth's `advanced.ipAddress.ipAddressHeaders`: only the trusted header. An empty list
 * makes Better Auth read no header at all (its default would be x-forwarded-for).
 */
export function betterAuthIpHeaders(clientIpHeader: string | undefined): string[] {
  return clientIpHeader ? [clientIpHeader] : [];
}

export const SHARED_LOGIN_BUCKET_WARNING =
  "CLIENT_IP_HEADER is unset: login rate limiting uses one shared bucket for all clients; set CLIENT_IP_HEADER to the proxy's client-IP header";

/**
 * Production without CLIENT_IP_HEADER still starts (spec M7a §3.2), but every login shares one
 * Better Auth rate-limit bucket. Called once, when auth is first initialised.
 */
export function warnIfSharedLoginBucket(
  env: { NODE_ENV?: string; CLIENT_IP_HEADER?: string },
  logger: { warn(message: string): void },
): void {
  if (env.NODE_ENV === "production" && !env.CLIENT_IP_HEADER) {
    logger.warn(SHARED_LOGIN_BUCKET_WARNING);
  }
}
