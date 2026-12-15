import { CLASSIFICATION_MODELS, estimateCostUsd, type Prioritization } from "@replywise/core";
import {
  getAiCredentialSummary,
  getClassificationModel,
  getPrioritization,
  summarizeAiUsage,
} from "@replywise/db";
import { connection } from "next/server";
import {
  deleteAiKeyAction,
  saveAiKeyAction,
  setClassificationModelAction,
  setPrioritizationAction,
} from "@/app/(app)/settings/ai/actions";
import { FormField } from "@/components/patterns/form-field";
import { SectionHeader } from "@/components/patterns/section-header";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { Input } from "@/components/ui/input";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { WritingSettings } from "./writing-settings";

const STATUS = {
  valid: { label: "Valid", variant: "neutral" },
  invalid: { label: "Rejected", variant: "danger" },
  unverified: { label: "Unverified", variant: "outline" },
} as const;

const PRIORITY_OPTIONS = [
  {
    value: "ai",
    label: "AI (recommended)",
    description:
      "Claude sorts your mail; uses your Anthropic key (Claude Haiku costs about US$0.0002 per email).",
  },
  {
    value: "rules",
    label: "Rules (free, basic)",
    description: "Simple rules from Gmail labels and senders; no AI cost.",
  },
  {
    value: "off",
    label: "Off",
    description: "No automatic sorting; saves all classification tokens.",
  },
] as const satisfies ReadonlyArray<{ value: Prioritization; label: string; description: string }>;

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
const usd = (n: number) => (n < 0.01 ? "< $0.01" : `$${n.toFixed(2)}`);

export async function AiSettings() {
  const user = await requireUser();
  await connection();
  const db = getDb();
  const [credential, model, usage, prioritization] = await Promise.all([
    getAiCredentialSummary(db, user.id),
    getClassificationModel(db, user.id),
    summarizeAiUsage(db, user.id, new Date(Date.now() - THIRTY_DAYS_MS)),
    getPrioritization(db, user.id),
  ]);

  return (
    <div className="mt-8 flex flex-col gap-8">
      <section aria-labelledby="ai-priority-heading" className="flex flex-col gap-3">
        <SectionHeader id="ai-priority-heading" title="Priority" />
        <form action={setPrioritizationAction} className="flex flex-col gap-3">
          <fieldset className="flex flex-col gap-2">
            <legend className="sr-only">Priority</legend>
            {PRIORITY_OPTIONS.map((option) => (
              <label key={option.value} className="flex items-start gap-2 text-body">
                <input
                  type="radio"
                  name="prioritization"
                  value={option.value}
                  defaultChecked={option.value === prioritization}
                  className="mt-1"
                />
                <span>
                  <span className="font-medium">{option.label}</span>
                  <span className="block text-meta text-muted-foreground">
                    {option.description}
                  </span>
                </span>
              </label>
            ))}
          </fieldset>
          <div>
            <Button type="submit" variant="secondary" size="sm">
              Save priority
            </Button>
          </div>
        </form>
      </section>
      <section
        aria-labelledby="ai-key-heading"
        className="flex flex-col gap-3 border-t border-border pt-6"
      >
        <SectionHeader id="ai-key-heading" title="Anthropic API key" />
        {credential ? (
          <div className="flex flex-wrap items-center gap-3 text-body">
            <span className="font-mono">••••{credential.keyHint}</span>
            <Chip variant={STATUS[credential.status].variant}>
              {STATUS[credential.status].label}
            </Chip>
            <form action={deleteAiKeyAction}>
              <Button type="submit" variant="secondary" size="sm">
                Remove key
              </Button>
            </form>
          </div>
        ) : (
          <p className="text-meta text-muted-foreground">
            No key yet. Replywise uses your own key; it is encrypted and never shown again.
          </p>
        )}
        <form action={saveAiKeyAction} className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <div className="flex-1">
            <FormField id="apiKey" label={credential ? "Replace key" : "API key"}>
              {(describedBy) => (
                <Input
                  id="apiKey"
                  name="apiKey"
                  type="password"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="sk-ant-…"
                  required
                  aria-describedby={describedBy}
                />
              )}
            </FormField>
          </div>
          <Button type="submit">Save key</Button>
        </form>
      </section>

      <section
        aria-labelledby="ai-model-heading"
        className="flex flex-col gap-3 border-t border-border pt-6"
      >
        <SectionHeader id="ai-model-heading" title="Classification model" />
        <form action={setClassificationModelAction} className="flex flex-col gap-3">
          <fieldset className="flex flex-col gap-2">
            <legend className="sr-only">Classification model</legend>
            {CLASSIFICATION_MODELS.map((option) => (
              <label key={option.id} className="flex items-start gap-2 text-body">
                <input
                  type="radio"
                  name="model"
                  value={option.id}
                  defaultChecked={option.id === model}
                  className="mt-1"
                />
                <span>
                  <span className="font-medium">{option.label}</span>
                  <span className="block text-meta text-muted-foreground">
                    {option.description}
                  </span>
                </span>
              </label>
            ))}
          </fieldset>
          <div>
            <Button type="submit" variant="secondary" size="sm">
              Save model
            </Button>
          </div>
        </form>
      </section>

      <WritingSettings />

      <section
        aria-labelledby="ai-usage-heading"
        className="flex flex-col gap-3 border-t border-border pt-6"
      >
        <SectionHeader id="ai-usage-heading" title="Usage, last 30 days" />
        {usage.length === 0 ? (
          <p className="text-meta text-muted-foreground">No AI calls yet.</p>
        ) : (
          <table className="w-full text-left text-body">
            <thead className="text-label text-muted-foreground">
              <tr>
                <th className="py-1 font-medium">Task</th>
                <th className="py-1 font-medium">Model</th>
                <th className="py-1 text-right font-medium">Calls</th>
                <th className="py-1 text-right font-medium">Tokens in / out</th>
                <th className="py-1 text-right font-medium">≈ Cost</th>
              </tr>
            </thead>
            <tbody>
              {usage.map((row) => {
                const cost = estimateCostUsd(row.model, row);
                return (
                  <tr key={`${row.task}-${row.model}`} className="border-t border-border">
                    <td className="py-1.5 capitalize">{row.task}</td>
                    <td className="py-1.5">{row.model}</td>
                    <td className="py-1.5 text-right text-label tabular-nums">{row.calls}</td>
                    <td className="py-1.5 text-right text-label tabular-nums">
                      {row.inputTokens.toLocaleString("en-US")} /{" "}
                      {row.outputTokens.toLocaleString("en-US")}
                    </td>
                    <td className="py-1.5 text-right text-label tabular-nums">
                      {cost === null ? "—" : usd(cost)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        <p className="text-meta text-muted-foreground">
          Estimates use list prices; your Anthropic bill is authoritative.
        </p>
      </section>
    </div>
  );
}

export function AiSettingsSkeleton() {
  return (
    <div className="mt-8 flex flex-col gap-3" aria-hidden>
      <div className="h-24 animate-pulse rounded-lg bg-muted" />
      <div className="h-24 animate-pulse rounded-lg bg-muted" />
    </div>
  );
}
