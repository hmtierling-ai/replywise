import { isOtherTab } from "@replywise/db";
import { Suspense } from "react";
import { OtherTabs } from "@/components/inbox/other-tabs";
import { LIST_PAGE_CLASS } from "@/components/inbox/reading-pane";
import { SearchBox } from "@/components/inbox/search-box";
import { ThreadList, ThreadListSkeleton } from "@/components/inbox/thread-list";
import { parseOpenParam } from "@/lib/reading-pane";

export const metadata = { title: "Other" };

async function OtherContent({
  searchParams,
}: {
  searchParams: PageProps<"/other">["searchParams"];
}) {
  const params = await searchParams;
  const raw = params.tab;
  const tab = typeof raw === "string" && isOtherTab(raw) ? raw : null;
  const openId = parseOpenParam(params.open);
  return (
    <>
      <OtherTabs active={tab} />
      <ThreadList view={{ kind: "other", tab }} openId={openId} />
    </>
  );
}

export default function OtherPage({ searchParams }: PageProps<"/other">) {
  return (
    <div className={LIST_PAGE_CLASS}>
      <h1 className="sr-only">Other</h1>
      <SearchBox />
      <Suspense fallback={<ThreadListSkeleton />}>
        <OtherContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
