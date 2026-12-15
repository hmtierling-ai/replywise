"use client";

import { useEffect, useRef, useState } from "react";
import { contrastRatio } from "@/lib/contrast";

/** One token: color chip, name, live value (read from CSS), optional contrast vs another token. */
export function TokenSwatch({ name, against }: { name: string; against?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [value, setValue] = useState("");
  const [ratio, setRatio] = useState<number | null>(null);
  useEffect(() => {
    if (!ref.current) return;
    const style = getComputedStyle(ref.current);
    const own = style.getPropertyValue(`--${name}`).trim();
    setValue(own);
    const other = against ? style.getPropertyValue(`--${against}`).trim() : "";
    setRatio(
      /^#[0-9a-f]{6}$/i.test(own) && /^#[0-9a-f]{6}$/i.test(other)
        ? contrastRatio(own, other)
        : null,
    );
  }, [name, against]);
  return (
    <div ref={ref} className="flex items-center gap-3">
      <span
        className="size-8 shrink-0 rounded-md border border-border"
        style={{ background: `var(--${name})` }}
      />
      <div className="flex min-w-0 flex-col">
        <span className="text-label">{`--${name}`}</span>
        <span className="text-meta text-muted-foreground">{value}</span>
      </div>
      {ratio !== null ? (
        <span className="ml-auto text-label text-muted-foreground">{`${ratio.toFixed(2)}:1`}</span>
      ) : null}
    </div>
  );
}
