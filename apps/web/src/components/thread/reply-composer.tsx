import type { ReplyTone } from "@replywise/core";
import Link from "next/link";
import {
  discardDraftAction,
  saveDraftEditAction,
  saveDraftToGmailAction,
} from "@/app/(app)/thread/[id]/actions";
import { editFailedSendAction } from "@/app/(app)/thread/[id]/send-actions";
import { LocalTime } from "@/components/local-time";
import { Eyebrow } from "@/components/patterns/eyebrow";
import { FieldError } from "@/components/patterns/field-error";
import { GenerateForm } from "@/components/thread/generate-form";
import { PlaceholderEditor } from "@/components/thread/placeholder-editor";
import { PlaceholderScope } from "@/components/thread/placeholder-scope";
import { SendControls } from "@/components/thread/send-controls";
import { SendCountdown } from "@/components/thread/send-countdown";
import { Button } from "@/components/ui/button";
import { Panel, PanelBody } from "@/components/ui/panel";
import { generationError, sendFailure } from "@/lib/draft-messages";
import { formatThreadTime } from "@/lib/inbox-format";

/** Draft data safe for rendering: the body is already decrypted, never the ciphertext. */
export interface DraftView {
  id: string;
  status:
    | "pending"
    | "generated"
    | "edited"
    | "saved"
    | "failed"
    | "scheduled"
    | "sending"
    | "sent"
    | "send_failed";
  /** Decrypted body; null for pending and failed drafts. */
  body: string | null;
  /** Decryption failed: show a discard-only message instead of the editor. */
  unreadable: boolean;
  /** Pending for longer than PENDING_STALE_MS. */
  stuck: boolean;
  error: string | null;
  providerDraftId: string | null;
  /** A save to Gmail is in flight (requested and not stale). */
  saving: boolean;
  savedAt: Date | null;
  /** When a scheduled send leaves its undo window. */
  sendAt: Date | null;
  sentAt: Date | null;
  /** Recipient and subject for the confirmation; null when it cannot be sent (not Gmail, or nobody to answer). */
  sendPreview: { to: string; subject: string } | null;
  /** send_failed with a code that proves nothing was sent: a new confirm is allowed. */
  canResend: boolean;
}

function DiscardForm({ draftId, threadId }: { draftId: string; threadId: string }) {
  return (
    <form action={discardDraftAction}>
      <input type="hidden" name="draftId" value={draftId} />
      <input type="hidden" name="threadId" value={threadId} />
      <Button type="submit" size="sm" variant="ghost">
        Discard
      </Button>
    </form>
  );
}

function ReadOnlyBody({ body }: { body: string | null }) {
  return (
    <p className="w-full whitespace-pre-wrap rounded-lg border border-border bg-surface px-3 py-2 text-body">
      {body ?? ""}
    </p>
  );
}

/** scheduled / sending / sent: the draft is locked (spec M6 §2.1). */
function SendStateItem({
  draft,
  gmailThreadHref,
  now,
}: {
  draft: DraftView;
  gmailThreadHref: string | null;
  now: Date;
}) {
  return (
    <div className="flex flex-col items-start gap-2">
      <ReadOnlyBody body={draft.body} />
      {draft.status === "scheduled" && draft.sendAt ? (
        <SendCountdown draftId={draft.id} sendAt={draft.sendAt.toISOString()} />
      ) : null}
      {draft.status === "sending" || (draft.status === "scheduled" && !draft.sendAt) ? (
        <p role="status" className="text-heading">
          Sending…
        </p>
      ) : null}
      {draft.status === "sent" ? (
        <p className="flex flex-wrap items-center gap-x-3 text-body">
          <span role="status" className="text-heading">
            Sent ✓
          </span>
          {draft.sentAt ? (
            <LocalTime
              iso={draft.sentAt.toISOString()}
              serverText={formatThreadTime(draft.sentAt, now)}
              className="text-meta text-muted-foreground"
            />
          ) : null}
          {gmailThreadHref ? (
            <a
              href={gmailThreadHref}
              target="_blank"
              rel="noopener noreferrer"
              className="underline underline-offset-4"
            >
              Open in Gmail
            </a>
          ) : null}
        </p>
      ) : null}
    </div>
  );
}

function FailedSendItem({ draft, threadId }: { draft: DraftView; threadId: string }) {
  return (
    <div className="flex flex-col items-start gap-2">
      <ReadOnlyBody body={draft.body} />
      <FieldError>{sendFailure(draft.error)}</FieldError>
      <div className="flex flex-wrap items-center gap-2">
        <form action={editFailedSendAction}>
          <input type="hidden" name="draftId" value={draft.id} />
          <input type="hidden" name="threadId" value={threadId} />
          <Button type="submit" size="sm" variant="secondary">
            Edit
          </Button>
        </form>
        {draft.canResend && draft.sendPreview && draft.body !== null ? (
          <SendControls
            draftId={draft.id}
            savedBody={draft.body}
            to={draft.sendPreview.to}
            subject={draft.sendPreview.subject}
            label="Try again"
          />
        ) : null}
      </div>
    </div>
  );
}

function DraftItem({
  draft,
  threadId,
  mailboxEmail,
  gmailThreadHref,
  now,
}: {
  draft: DraftView;
  threadId: string;
  mailboxEmail: string;
  gmailThreadHref: string | null;
  now: Date;
}) {
  if (draft.status === "pending" && !draft.stuck) {
    return (
      <div className="flex flex-col items-start gap-2">
        <p role="status" className="text-heading">
          Writing a reply…
        </p>
        <DiscardForm draftId={draft.id} threadId={threadId} />
      </div>
    );
  }
  if (draft.status === "pending" || draft.status === "failed" || draft.unreadable) {
    const message = draft.unreadable
      ? "This draft can't be read. Discard it and generate a new one."
      : draft.status === "pending"
        ? "Writing this reply took too long."
        : generationError(draft.error ?? "internal");
    return (
      <div className="flex flex-col items-start gap-2">
        <FieldError>{message}</FieldError>
        <DiscardForm draftId={draft.id} threadId={threadId} />
      </div>
    );
  }
  if (draft.status === "scheduled" || draft.status === "sending" || draft.status === "sent") {
    return <SendStateItem draft={draft} gmailThreadHref={gmailThreadHref} now={now} />;
  }
  if (draft.status === "send_failed") {
    return <FailedSendItem draft={draft} threadId={threadId} />;
  }
  return (
    <PlaceholderScope>
      <form className="flex flex-col gap-2">
        <input type="hidden" name="draftId" value={draft.id} />
        <input type="hidden" name="threadId" value={threadId} />
        <label htmlFor={`draft-body-${draft.id}`} className="sr-only">
          Reply draft
        </label>
        <PlaceholderEditor
          id={`draft-body-${draft.id}`}
          name="body"
          defaultValue={draft.body ?? ""}
          rows={10}
          maxLength={20000}
        />
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="submit"
            size="sm"
            variant="secondary"
            disabled={draft.saving}
            formAction={saveDraftEditAction}
          >
            Save edits
          </Button>
          <Button
            type="submit"
            size="sm"
            disabled={draft.saving}
            formAction={saveDraftToGmailAction}
          >
            {draft.providerDraftId ? "Update Gmail draft" : "Save to Gmail"}
          </Button>
          {draft.sendPreview && draft.body !== null ? (
            <SendControls
              draftId={draft.id}
              savedBody={draft.body}
              to={draft.sendPreview.to}
              subject={draft.sendPreview.subject}
              disabled={draft.saving}
            />
          ) : null}
          <Button
            type="submit"
            size="sm"
            variant="ghost"
            disabled={draft.saving}
            formAction={discardDraftAction}
          >
            Discard
          </Button>
        </div>
        {draft.error ? <FieldError>{generationError(draft.error ?? "internal")}</FieldError> : null}
        <p className="text-meta text-muted-foreground">
          Your signature is added when saving or sending. "Send…" asks you to confirm and gives you
          10 seconds to undo; nothing is ever sent automatically.
        </p>
        <p className="flex flex-wrap items-center gap-x-3 text-meta text-muted-foreground">
          {draft.saving ? (
            <span role="status">Saving to Gmail…</span>
          ) : draft.savedAt ? (
            <span>
              Saved to Gmail{" "}
              <LocalTime
                iso={draft.savedAt.toISOString()}
                serverText={formatThreadTime(draft.savedAt, now)}
              />
            </span>
          ) : null}
          <a
            href={`https://mail.google.com/mail/u/?authuser=${encodeURIComponent(mailboxEmail)}#drafts`}
            target="_blank"
            rel="noopener noreferrer"
            className="underline underline-offset-4"
          >
            Open Gmail drafts
          </a>
        </p>
      </form>
    </PlaceholderScope>
  );
}

export function ReplyComposer({
  threadId,
  drafts,
  defaultTone,
  hasValidKey,
  mailboxEmail,
  gmailThreadHref,
  now,
}: {
  threadId: string;
  /** Newest first. */
  drafts: DraftView[];
  defaultTone: ReplyTone;
  hasValidKey: boolean;
  mailboxEmail: string;
  gmailThreadHref: string | null;
  now: Date;
}) {
  const sendRunning = drafts.some((d) => d.status === "scheduled" || d.status === "sending");
  return (
    <section aria-label="Reply" className="mt-6">
      <Panel>
        <PanelBody>
          <Eyebrow as="h2" className="mb-2">
            Reply
          </Eyebrow>
          {hasValidKey ? (
            sendRunning ? null : (
              <GenerateForm
                threadId={threadId}
                defaultTone={defaultTone}
                regenerate={drafts.length > 0}
              />
            )
          ) : (
            <Link href="/settings/ai" className="text-body underline underline-offset-4">
              Add your Anthropic key to write replies
            </Link>
          )}
          {drafts.length > 0 ? (
            <ol className="mt-4 flex flex-col gap-3">
              {drafts.map((draft, index) => (
                <li key={draft.id}>
                  <details open={index === 0} className="group">
                    <summary className="cursor-pointer text-label text-muted-foreground">
                      {index === 0 ? "Latest draft" : "Earlier draft"}
                    </summary>
                    <div className="mt-2">
                      <DraftItem
                        draft={draft}
                        threadId={threadId}
                        mailboxEmail={mailboxEmail}
                        gmailThreadHref={gmailThreadHref}
                        now={now}
                      />
                    </div>
                  </details>
                </li>
              ))}
            </ol>
          ) : null}
        </PanelBody>
      </Panel>
    </section>
  );
}
