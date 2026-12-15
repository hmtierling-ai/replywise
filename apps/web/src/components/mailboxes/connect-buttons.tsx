import { MAIL_PROVIDERS, type MailProviderId } from "@replywise/core";
import { connectMailboxAction } from "@/app/(app)/settings/mailboxes/actions";
import { Button } from "@/components/ui/button";
import { notConfiguredText, PROVIDER_LABEL } from "@/lib/mailbox-messages";

export function ConnectButtons({ configured }: { configured: MailProviderId[] }) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
      {MAIL_PROVIDERS.map((provider) => {
        const enabled = configured.includes(provider);
        const hintId = `connect-${provider}-hint`;
        return (
          <form key={provider} action={connectMailboxAction} className="flex flex-col gap-1">
            <input type="hidden" name="provider" value={provider} />
            <Button
              type="submit"
              variant="secondary"
              disabled={!enabled}
              aria-describedby={enabled ? undefined : hintId}
              className="w-full sm:w-auto"
            >
              Connect {PROVIDER_LABEL[provider]}
            </Button>
            {enabled ? null : (
              <p id={hintId} className="max-w-xs text-meta text-muted-foreground">
                {notConfiguredText(provider)}
              </p>
            )}
          </form>
        );
      })}
    </div>
  );
}
