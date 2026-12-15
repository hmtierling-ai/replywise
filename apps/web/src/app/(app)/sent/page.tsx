import { Suspense } from "react";
import { LIST_PAGE_CLASS } from "@/components/inbox/reading-pane";
import { SearchBox } from "@/components/inbox/search-box";
import { ThreadList, ThreadListSkeleton } from "@/components/inbox/thread-list";
import { parseOpenParam } from "@/lib/reading-pane";

export const metadata = { title: "Sent" };

async function SentContent({ searchParams }: { searchParams: PageProps<"/sent">["searchParams"] }) {
  const openId = parseOpenParam((await searchParams).open);
  return <ThreadList view={{ kind: "sent" }} openId={openId} />;
}

export default function SentPage({ searchParams }: PageProps<"/sent">) {
  return (
    <div className={LIST_PAGE_CLASS}>
      <h1 className="sr-only">Sent</h1>
      <SearchBox />
      <Suspense fallback={<ThreadListSkeleton />}>
        <SentContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
