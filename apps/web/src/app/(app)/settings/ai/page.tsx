import { CircleCheck } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { Notice } from "@/components/patterns/notice";
import { PageHeader } from "@/components/patterns/page-header";
import { AiSettings, AiSettingsSkeleton } from "@/components/settings/ai-settings";
import { AI_ERROR_MESSAGES, AI_SUCCESS_MESSAGES } from "@/lib/ai-messages";

export const metadata = { title: "AI" };

async function Flash({
  searchParams,
}: {
  searchParams: PageProps<"/settings/ai">["searchParams"];
}) {
  const params = await searchParams;
  const error = typeof params.error === "string" ? AI_ERROR_MESSAGES[params.error] : undefined;
  const saved = typeof params.saved === "string" ? AI_SUCCESS_MESSAGES[params.saved] : undefined;
  if (error) {
    return (
      <Notice tone="danger" className="mt-6">
        {error}
      </Notice>
    );
  }
  if (saved) {
    return (
      <Notice tone="info" icon={CircleCheck} className="mt-6">
        {saved}
      </Notice>
    );
  }
  return null;
}

export default function AiSettingsPage({ searchParams }: PageProps<"/settings/ai">) {
  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-8 sm:px-6 sm:py-12">
      <PageHeader
        back={
          <Link href="/settings" className="text-label text-muted-foreground hover:text-foreground">
            ← Settings
          </Link>
        }
        title="AI"
      />
      <p className="mt-1 text-meta text-muted-foreground">
        Replywise sorts your inbox with free rules by default, or with your own Anthropic key if you
        choose AI. It never sends email without your confirmation.
      </p>
      <Suspense fallback={null}>
        <Flash searchParams={searchParams} />
      </Suspense>
      <Suspense fallback={<AiSettingsSkeleton />}>
        <AiSettings />
      </Suspense>
    </div>
  );
}
