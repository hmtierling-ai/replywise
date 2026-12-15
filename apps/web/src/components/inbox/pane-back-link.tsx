"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { openHref } from "@/lib/reading-pane";

/** Narrow screens show only the pane: this returns to the list (spec M9 §1). */
export function PaneBackLink() {
  const href = openHref(usePathname(), useSearchParams().toString(), null);
  return (
    <Link href={href} className="text-label text-muted-foreground hover:text-foreground lg:hidden">
      ← Back
    </Link>
  );
}
