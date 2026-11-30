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
