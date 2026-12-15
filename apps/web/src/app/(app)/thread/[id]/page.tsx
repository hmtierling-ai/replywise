import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ThreadView } from "@/components/thread/thread-view";
import { requireUser } from "@/lib/auth";
import { loadThreadViewProps } from "@/lib/thread-view-data";

export const metadata = { title: "Thread" };

async function ThreadContent({ params }: { params: PageProps<"/thread/[id]">["params"] }) {
  const user = await requireUser();
  const { id } = await params;
  const props = await loadThreadViewProps(user.id, id);
  if (!props) notFound();
  return <ThreadView {...props} />;
}

export default function ThreadPage({ params }: PageProps<"/thread/[id]">) {
  return (
    <Suspense fallback={<div className="mx-auto h-64 w-full max-w-3xl animate-pulse px-6 py-6" />}>
      <ThreadContent params={params} />
    </Suspense>
  );
}
