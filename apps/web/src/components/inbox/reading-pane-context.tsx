"use client";

import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from "react";

interface PaneState {
  checked: number;
  setChecked(count: number): void;
}

const ReadingPaneContext = createContext<PaneState | null>(null);

/** Lets the pane's Delete know whether list rows are checked (spec M9 §1: `#` precedence). */
export function ReadingPaneProvider({ children }: { children: ReactNode }) {
  const [checked, setChecked] = useState(0);
  const value = useMemo(() => ({ checked, setChecked }), [checked]);
  return <ReadingPaneContext value={value}>{children}</ReadingPaneContext>;
}

/** Called by the list's selection; a no-op outside a reading pane. */
export function useReportSelection(size: number): void {
  const setChecked = useContext(ReadingPaneContext)?.setChecked;
  useEffect(() => {
    if (!setChecked) return;
    setChecked(size);
    return () => setChecked(0);
  }, [setChecked, size]);
}

export function useRowsSelected(): boolean {
  return (useContext(ReadingPaneContext)?.checked ?? 0) > 0;
}
