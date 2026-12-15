import { ComponentsShowcase, PatternsShowcase } from "@/components/design-system/showcase";
import { ThemeColumns } from "@/components/design-system/theme-columns";
import { TokenSwatch } from "@/components/design-system/token-swatch";
import { PageHeader } from "@/components/patterns/page-header";
import { PRIMITIVES, ROLES, TEXT_STYLES } from "@/lib/design-tokens";

export const metadata = { title: "Design system" };

function Foundations() {
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        {PRIMITIVES.map((name) => (
          <TokenSwatch key={name} name={name} />
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {ROLES.map((name) => (
          <TokenSwatch
            key={name}
            name={name}
            against={name === "primary-foreground" ? "primary" : "background"}
          />
        ))}
      </div>
      <div className="flex flex-col gap-2">
        {/* Class names are written out: Tailwind only generates complete strings it finds. */}
        <p className="text-display">{TEXT_STYLES[0]} — The quick brown fox</p>
        <p className="text-title">{TEXT_STYLES[1]} — The quick brown fox</p>
        <p className="text-heading">{TEXT_STYLES[2]} — The quick brown fox</p>
        <p className="text-body">{TEXT_STYLES[3]} — The quick brown fox</p>
        <p className="text-meta">{TEXT_STYLES[4]} — The quick brown fox</p>
        <p className="text-label">{TEXT_STYLES[5]} — The quick brown fox</p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <div className="size-12 rounded-sm border border-border bg-surface" />
        <div className="size-12 rounded-md border border-border bg-surface" />
        <div className="size-12 rounded-lg border border-border bg-surface" />
        <div className="size-12 rounded-xl border border-border bg-surface" />
      </div>
    </>
  );
}

export default function DesignSystemPage() {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-10 px-4 py-8 sm:px-6 sm:py-12">
      <PageHeader eyebrow="Replywise" title="Design system" />
      <section className="flex flex-col gap-4">
        <h2 className="text-heading">Foundations</h2>
        <ThemeColumns>
          <Foundations />
        </ThemeColumns>
      </section>
      <section className="flex flex-col gap-4">
        <h2 className="text-heading">Components</h2>
        <ThemeColumns>
          <ComponentsShowcase />
        </ThemeColumns>
      </section>
      <section className="flex flex-col gap-4">
        <h2 className="text-heading">Patterns</h2>
        <ThemeColumns>
          <PatternsShowcase />
        </ThemeColumns>
      </section>
    </div>
  );
}
