"use client";

import { findPlaceholders, splitPlaceholders } from "@replywise/core";
import { useEffect, useMemo, useRef, useState } from "react";
import { fieldsToFillText } from "@/lib/placeholder-messages";
import { useReportPlaceholders } from "./placeholder-scope";

// Mirror and textarea must share every box and text metric, or the highlight drifts.
const BOX =
  "rounded-lg border px-3 py-2 text-sm whitespace-pre-wrap break-words [scrollbar-gutter:stable]";

/**
 * The reply editor (spec M9 §2): the same plain textarea as before, with an aria-hidden mirror
 * behind it that paints "[date]"-style placeholders amber, and a hint listing what is left.
 */
export function PlaceholderEditor({
  id,
  name,
  defaultValue,
  rows,
  maxLength,
}: {
  id: string;
  name: string;
  defaultValue: string;
  rows: number;
  maxLength: number;
}) {
  const [text, setText] = useState(defaultValue);
  const mirror = useRef<HTMLDivElement>(null);
  const report = useReportPlaceholders();
  const found = useMemo(() => findPlaceholders(text), [text]);
  useEffect(() => {
    report?.(found);
  }, [report, found]);
  const hintId = `${id}-fields`;

  return (
    <div className="flex flex-col gap-1">
      <div className="relative rounded-lg bg-background">
        <div
          ref={mirror}
          aria-hidden
          className={`${BOX} pointer-events-none absolute inset-0 overflow-hidden border-transparent text-transparent`}
        >
          {splitPlaceholders(text).map((part) =>
            part.placeholder ? (
              <mark
                key={part.start}
                className="rounded-sm bg-amber-200 text-transparent dark:bg-amber-500/40"
              >
                {part.text}
              </mark>
            ) : (
              <span key={part.start}>{part.text}</span>
            ),
          )}
          {/* Keeps a trailing newline's line box, so both layers have the same height. */}
          {"​"}
        </div>
        <textarea
          id={id}
          name={name}
          value={text}
          rows={rows}
          maxLength={maxLength}
          aria-describedby={found.length > 0 ? hintId : undefined}
          onChange={(event) => setText(event.target.value)}
          onScroll={(event) => {
            if (mirror.current) mirror.current.scrollTop = event.currentTarget.scrollTop;
          }}
          className={`${BOX} relative block w-full border-border bg-transparent`}
        />
      </div>
      {found.length > 0 ? (
        <p id={hintId} className="text-xs text-amber-700 dark:text-amber-400">
          {fieldsToFillText(found)}
        </p>
      ) : null}
    </div>
  );
}
