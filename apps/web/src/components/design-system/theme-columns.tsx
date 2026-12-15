import type { ReactNode } from "react";

/** Renders the same content in light and dark, side by side from lg (spec M10 §3.1). */
export function ThemeColumns({ children }: { children: ReactNode }) {
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {(["light", "dark"] as const).map((theme) => (
        <section
          key={theme}
          aria-label={theme === "light" ? "Light theme" : "Dark theme"}
          className={`${theme} flex flex-col gap-6 rounded-lg border border-border bg-background p-5 text-foreground`}
        >
          {children}
        </section>
      ))}
    </div>
  );
}
