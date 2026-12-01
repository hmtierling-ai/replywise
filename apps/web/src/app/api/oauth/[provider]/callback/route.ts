import { isMailProviderId } from "@replywise/core";
import { abandonConnect, ConnectError, completeConnect, MAILBOXES_PATH } from "@replywise/mailbox";
import { type NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { errorFields } from "@/lib/log-fields";
import { getLogger } from "@/lib/logger";
import { appUrl, getMailboxDeps, oauthCallbackUrl, requestContext } from "@/lib/mailbox";

export async function GET(
  request: NextRequest,
  ctx: RouteContext<"/api/oauth/[provider]/callback">,
) {
  const back = (params: Record<string, string>) =>
    NextResponse.redirect(appUrl(`${MAILBOXES_PATH}?${new URLSearchParams(params)}`));

  const session = await getSession();
  if (!session) return NextResponse.redirect(appUrl("/sign-in"));

  const { provider } = await ctx.params;
  if (!isMailProviderId(provider)) return back({ error: "not_configured" });

  const query = request.nextUrl.searchParams;
  const providerError = query.get("error");
  if (providerError) {
    // The flow is over: consume its state now, not at the hourly purge (spec M7a §3.3).
    const state = query.get("state");
    if (state) {
      await abandonConnect(getMailboxDeps(), { userId: session.user.id, state }).catch(
        (error: unknown) => {
          getLogger().warn({ provider, error: errorFields(error) }, "oauth state not consumed");
        },
      );
    }
    return back({ error: providerError === "access_denied" ? "access_denied" : "provider_error" });
  }
  const code = query.get("code");
  const state = query.get("state");
  if (!code || !state) return back({ error: "invalid_state" });

  try {
    await completeConnect(getMailboxDeps(), {
      userId: session.user.id,
      provider,
      code,
      state,
      redirectUri: oauthCallbackUrl(provider),
      context: requestContext(request.headers),
    });
    return back({ connected: provider });
  } catch (error) {
    if (error instanceof ConnectError) {
      if (error.revokeError) {
        getLogger().warn(
          { provider, reason: error.reason, revokeError: error.revokeError },
          "fresh mailbox grant not revoked",
        );
      }
      return back({ error: error.reason });
    }
    getLogger().error({ provider, error: errorFields(error) }, "mailbox connect failed");
    return back({ error: "provider_error" });
  }
}
