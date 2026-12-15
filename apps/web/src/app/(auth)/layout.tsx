export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="grid min-h-dvh place-items-center bg-background px-4 py-12">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex items-center justify-center gap-2 text-heading">
          <span
            aria-hidden
            className="grid size-7 place-items-center rounded-md bg-primary text-label text-primary-foreground"
          >
            R
          </span>
          Replywise
        </div>
        <div className="rounded-lg border border-dashed border-border p-2">{children}</div>
      </div>
    </div>
  );
}
