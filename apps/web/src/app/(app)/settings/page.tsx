import Link from "next/link";
import { PageHeader } from "@/components/patterns/page-header";
import { SectionHeader } from "@/components/patterns/section-header";
import { ThemeSelector } from "@/components/theme-selector";

export const metadata = { title: "Settings" };

const ACTION_LINK = "text-label text-foreground underline-offset-4 hover:underline";

export default function SettingsPage() {
  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-8 sm:px-6 sm:py-12">
      <PageHeader title="Settings" />
      <section className="mt-8 border-t border-border pt-6">
        <SectionHeader
          title="Mailboxes"
          description="Connect, reconnect or remove Gmail and Outlook accounts."
          action={
            <Link href="/settings/mailboxes" className={ACTION_LINK}>
              Manage mailboxes →
            </Link>
          }
        />
      </section>
      <section className="mt-6 border-t border-border pt-6">
        <SectionHeader
          title="AI"
          description="Your Anthropic API key, classification model and usage."
          action={
            <Link href="/settings/ai" className={ACTION_LINK}>
              Manage AI →
            </Link>
          }
        />
      </section>
      <section className="mt-6 border-t border-border pt-6">
        <SectionHeader
          title="Appearance"
          description="Choose light, dark, or follow your system."
          action={<ThemeSelector />}
        />
      </section>
      <p className="mt-12 border-t border-border pt-6">
        <Link
          href="/design-system"
          className="text-label text-muted-foreground hover:text-foreground"
        >
          Design system
        </Link>
      </p>
    </div>
  );
}
