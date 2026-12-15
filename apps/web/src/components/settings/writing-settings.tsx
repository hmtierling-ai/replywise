import { AI_MODELS, REPLY_TONE_META, REPLY_TONES } from "@replywise/core";
import { getWritingPreferences } from "@replywise/db";
import { connection } from "next/server";
import { saveWritingPreferencesAction } from "@/app/(app)/settings/ai/actions";
import { FormField } from "@/components/patterns/form-field";
import { SectionHeader } from "@/components/patterns/section-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";

/** Reads the session and DB; render inside <Suspense>. */
export async function WritingSettings() {
  const user = await requireUser();
  await connection();
  const prefs = await getWritingPreferences(getDb(), user.id);

  return (
    <section
      aria-labelledby="ai-writing-heading"
      className="flex flex-col gap-3 border-t border-border pt-6"
    >
      <SectionHeader
        id="ai-writing-heading"
        title="Writing preferences"
        description="These shape the reply drafts Replywise writes. Drafts stay in Replywise until you choose to save one to Gmail; nothing is ever sent."
      />
      <form action={saveWritingPreferencesAction} className="flex flex-col gap-5">
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-body">Default tone</legend>
          {REPLY_TONES.map((tone) => (
            <label key={tone} className="flex items-start gap-2 text-body">
              <input
                type="radio"
                name="defaultTone"
                value={tone}
                defaultChecked={tone === prefs.defaultTone}
                className="mt-1"
              />
              <span>
                <span className="font-medium">{REPLY_TONE_META[tone].label}</span>
                <span className="block text-meta text-muted-foreground">
                  {REPLY_TONE_META[tone].description}
                </span>
              </span>
            </label>
          ))}
        </fieldset>

        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-body">Reply model</legend>
          {AI_MODELS.map((option) => (
            <label key={option.id} className="flex items-start gap-2 text-body">
              <input
                type="radio"
                name="generationModel"
                aria-label={`Reply model: ${option.label}`}
                value={option.id}
                defaultChecked={option.id === prefs.generationModel}
                className="mt-1"
              />
              <span>
                <span className="font-medium">{option.label}</span>
                <span className="block text-meta text-muted-foreground">{option.description}</span>
              </span>
            </label>
          ))}
        </fieldset>

        <FormField
          id="signature"
          label="Signature"
          help={"Added to the end of drafts saved to Gmail."}
        >
          {(describedBy) => (
            <Textarea
              id="signature"
              name="signature"
              rows={3}
              maxLength={1000}
              defaultValue={prefs.signature}
              aria-describedby={describedBy}
            />
          )}
        </FormField>

        <FormField
          id="writingStyleNotes"
          label="Writing style notes"
          help={<>e.g. I write short paragraphs and sign off with &apos;Cheers&apos;.</>}
        >
          {(describedBy) => (
            <Textarea
              id="writingStyleNotes"
              name="writingStyleNotes"
              rows={4}
              maxLength={2000}
              defaultValue={prefs.writingStyleNotes}
              aria-describedby={describedBy}
            />
          )}
        </FormField>

        <FormField
          id="replyLanguage"
          label="Reply language"
          help={"Leave empty to reply in the language of the email."}
        >
          {(describedBy) => (
            <Input
              id="replyLanguage"
              name="replyLanguage"
              maxLength={35}
              defaultValue={prefs.replyLanguage ?? ""}
              placeholder="Same as the email"
              aria-describedby={describedBy}
            />
          )}
        </FormField>

        <div>
          <Button type="submit" variant="secondary" size="sm">
            Save writing preferences
          </Button>
        </div>
      </form>
    </section>
  );
}
