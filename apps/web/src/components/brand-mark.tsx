/** The Replywise wordmark: a mono "RW/" index mark before the name. One place to restyle the brand. */
export function BrandMark() {
  return (
    <span className="inline-flex items-baseline gap-2 text-heading">
      <span aria-hidden className="text-label text-muted-foreground">
        RW/
      </span>
      Replywise
    </span>
  );
}
