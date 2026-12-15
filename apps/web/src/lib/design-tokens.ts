/** Names of the design tokens (spec M10 §1). Values live only in src/app/globals.css. */

export const TEXT_STYLES = ["display", "title", "heading", "body", "meta", "label"] as const;
export type TextStyle = (typeof TEXT_STYLES)[number];

export const PRIMITIVES = [
  "paper-50",
  "paper-100",
  "paper-200",
  "paper-300",
  "ink-900",
  "ink-800",
  "ink-750",
  "ink-700",
  "ink-600",
  "ink-400",
  "orange-400",
  "orange-500",
  "orange-700",
  "red-600",
  "red-400",
  "amber-200",
  "amber-700",
] as const;

export const ROLES = [
  "background",
  "surface",
  "foreground",
  "muted-foreground",
  "border",
  "hover",
  "primary",
  "primary-foreground",
  "accent",
  "accent-foreground",
  "danger",
  "highlight",
  "focus-ring",
] as const;
export type Role = (typeof ROLES)[number];

/** WCAG AA pairs checked in light and dark (spec M10 §4.2): 4.5 for text, 3 for graphics. */
export const CONTRAST_PAIRS: readonly { fg: Role; bg: Role; min: 3 | 4.5 }[] = [
  ...(["foreground", "muted-foreground", "accent-foreground", "danger"] as const).flatMap((fg) =>
    (["background", "surface"] as const).map((bg) => ({ fg, bg, min: 4.5 as const })),
  ),
  { fg: "foreground", bg: "hover", min: 4.5 },
  { fg: "muted-foreground", bg: "hover", min: 4.5 },
  { fg: "primary-foreground", bg: "primary", min: 4.5 },
  { fg: "primary-foreground", bg: "danger", min: 4.5 },
  { fg: "foreground", bg: "highlight", min: 4.5 },
  { fg: "accent", bg: "background", min: 3 },
  { fg: "accent", bg: "surface", min: 3 },
  { fg: "focus-ring", bg: "background", min: 3 },
  { fg: "focus-ring", bg: "surface", min: 3 },
  { fg: "focus-ring", bg: "primary", min: 3 },
];
