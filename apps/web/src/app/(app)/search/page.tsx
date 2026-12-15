import { listMailAccounts, SEARCH_MAX_CHARS, SEARCH_MIN_CHARS, searchThreads } from "@replywise/db";
import { connection } from "next/server";
import { Suspense } from "react";
import { LIST_PAGE_CLASS, ReadingPane } from "@/components/inbox/reading-pane";
import { SearchBox } from "@/components/inbox/search-box";
import { ThreadListSkeleton, ThreadRows } from "@/components/inbox/thread-list";
import { EmptyState } from "@/components/patterns/empty-state";
import { GmailSearch } from "@/components/search/gmail-search";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { parseOpenParam } from "@/lib/reading-pane";

export const metadata = { title: "Search" };

async function SearchContent({
  searchParams,
}: {
  searchParams: PageProps<"/search">["searchParams"];
}) {
  const user = await requireUser();
  const params = await searchParams;
  const raw = params.q;
  const openId = parseOpenParam(params.open);
  const q = (typeof raw === "string" ? raw : "").trim().slice(0, SEARCH_MAX_CHARS);
  await connection();
  const db = getDb();
  const [mailboxes, results] = await Promise.all([
    listMailAccounts(db, user.id),
    searchThreads(db, user.id, q),
  ]);
  const gmail = mailboxes
    .filter((m) => m.provider === "gmail")
    .map((m) => ({ id: m.id, emailAddress: m.emailAddress }));
  const searchable = q.length >= SEARCH_MIN_CHARS;
  const list = (
    <>
      {results.length === 0 ? (
        <EmptyState
          headingAs="h1"
          framed
          title="No matches in Replywise"
          description="Replywise searches subjects, senders and previews of synced mail. Try searching all of Gmail below."
        />
      ) : (
        <ThreadRows threads={results} mailboxes={mailboxes} now={new Date()} />
      )}
      {gmail.length > 0 ? <GmailSearch key={q} q={q} mailboxes={gmail} /> : null}
    </>
  );
  return (
    <>
      <SearchBox defaultValue={q} />
      {searchable ? (
        results.length === 0 && !openId ? (
          list
        ) : (
          <ReadingPane list={list} openId={openId} rowIds={results.map((thread) => thread.id)} />
        )
      ) : (
        <p className="px-4 py-4 text-meta text-muted-foreground sm:px-6">
          Type at least 2 characters to search subjects, senders and previews.
        </p>
      )}
    </>
  );
}

export default function SearchPage({ searchParams }: PageProps<"/search">) {
  return (
    <div className={LIST_PAGE_CLASS}>
      <h1 className="sr-only">Search</h1>
      <Suspense fallback={<ThreadListSkeleton />}>
        <SearchContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
