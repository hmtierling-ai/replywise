import { Suspense } from "react";
import { AiStatusBanner } from "@/components/inbox/ai-status-banner";
import { LIST_PAGE_CLASS } from "@/components/inbox/reading-pane";
import { SearchBox } from "@/components/inbox/search-box";
import { ThreadList, ThreadListSkeleton } from "@/components/inbox/thread-list";
import { parseOpenParam } from "@/lib/reading-pane";

export const metadata = { title: "All mail" };

async function InboxContent({
  searchParams,
}: {
  searchParams: PageProps<"/inbox">["searchParams"];
}) {
  const openId = parseOpenParam((await searchParams).open);
  return <ThreadList view={{ kind: "inbox" }} openId={openId} />;
}

export default function InboxPage({ searchParams }: PageProps<"/inbox">) {
  return (
    <div className={LIST_PAGE_CLASS}>
      <h1 className="sr-only">All mail</h1>
      <SearchBox />
      <Suspense fallback={null}>
        <AiStatusBanner />
      </Suspense>
      <Suspense fallback={<ThreadListSkeleton />}>
        <InboxContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
