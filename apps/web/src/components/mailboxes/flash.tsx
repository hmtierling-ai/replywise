import { CircleCheck } from "lucide-react";
import { Notice } from "@/components/patterns/notice";
import { flashFromSearchParams } from "@/lib/mailbox-messages";

/** Reads searchParams; render inside <Suspense>. */
export async function MailboxFlash({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const flash = flashFromSearchParams(await searchParams);
  if (!flash) return null;
  if (flash.tone === "error") {
    return (
      <Notice tone="danger" className="mt-6">
        <p>{flash.message}</p>
      </Notice>
    );
  }
  return (
    <Notice tone="info" icon={flash.tone === "success" ? CircleCheck : undefined} className="mt-6">
      <p>{flash.message}</p>
    </Notice>
  );
}
