import { CATEGORY_META, categoryFromSlug, INBOX_CATEGORIES } from "@replywise/core";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AiStatusBanner } from "@/components/inbox/ai-status-banner";
import { SearchBox } from "@/components/inbox/search-box";
import { ThreadList, ThreadListSkeleton } from "@/components/inbox/thread-list";

// The root layout sets `instant = false` and reads headers(), so these params only produce
// empty shells: every category page still renders per request (nonce CSP, spec M7a §3.1).
export function generateStaticParams() {
  return INBOX_CATEGORIES.map((category) => ({ category: CATEGORY_META[category].slug }));
}

export async function generateMetadata({ params }: PageProps<"/inbox/[category]">) {
  const category = categoryFromSlug((await params).category);
  return { title: category ? CATEGORY_META[category].label : "Not found" };
}

export default async function CategoryPage({ params }: PageProps<"/inbox/[category]">) {
  const category = categoryFromSlug((await params).category);
  if (!category) notFound();
  return (
    <div className="mx-auto w-full max-w-4xl">
      <h1 className="sr-only">{CATEGORY_META[category].label}</h1>
      <SearchBox />
      <Suspense fallback={null}>
        <AiStatusBanner />
      </Suspense>
      <Suspense fallback={<ThreadListSkeleton />}>
        <ThreadList view={{ kind: "inbox", category }} />
      </Suspense>
    </div>
  );
}
