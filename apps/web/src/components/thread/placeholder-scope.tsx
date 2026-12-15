"use client";

import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from "react";

type Report = (list: readonly string[]) => void;

interface Scope {
  /** Placeholders in the editor right now; null until the editor reports. */
  list: readonly string[] | null;
  report: Report;
}

const PlaceholderContext = createContext<Scope | null>(null);

const same = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((value, index) => value === b[index]);

/** Shares one draft editor's live placeholders with its Send button (spec M9 §2). */
export function PlaceholderScope({ children }: { children: ReactNode }) {
  const [list, setList] = useState<readonly string[] | null>(null);
  const report = useCallback<Report>(
    (next) => setList((current) => (current && same(current, next) ? current : [...next])),
    [],
  );
  const value = useMemo(() => ({ list, report }), [list, report]);
  return <PlaceholderContext value={value}>{children}</PlaceholderContext>;
}

export function useReportPlaceholders(): Report | null {
  return useContext(PlaceholderContext)?.report ?? null;
}

/** Null outside a scope or before the editor reported: callers fall back to the saved body. */
export function useLivePlaceholders(): readonly string[] | null {
  return useContext(PlaceholderContext)?.list ?? null;
}
