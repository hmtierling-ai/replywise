import type { ReactNode } from "react";
import { EmptyState } from "@/components/patterns/empty-state";
import { Eyebrow } from "@/components/patterns/eyebrow";
import { FormField } from "@/components/patterns/form-field";
import { ListRow } from "@/components/patterns/list-row";
import { Notice } from "@/components/patterns/notice";
import { SectionHeader } from "@/components/patterns/section-header";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { Input } from "@/components/ui/input";
import { Panel, PanelBody, PanelFooter, PanelHeader } from "@/components/ui/panel";
import { Textarea } from "@/components/ui/textarea";

const BUTTON_VARIANTS = ["primary", "secondary", "ghost", "danger"] as const;
const CHIP_VARIANTS = ["neutral", "accent", "outline", "danger"] as const;

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-3">
      <Eyebrow>{title}</Eyebrow>
      {children}
    </div>
  );
}

/** Every component state, rendered inside each theme column. Inert: no handlers, no network. */
export function ComponentsShowcase() {
  return (
    <>
      <Group title="Button">
        <div className="flex flex-wrap items-center gap-2">
          {BUTTON_VARIANTS.flatMap((variant) =>
            (["sm", "md"] as const).map((size) => (
              <Button key={`${variant}-${size}`} variant={variant} size={size}>
                {`${variant} ${size}`}
              </Button>
            )),
          )}
          <Button disabled>Disabled</Button>
        </div>
      </Group>
      <Group title="Chip">
        <div className="flex flex-wrap items-center gap-2">
          {CHIP_VARIANTS.map((variant) => (
            <Chip key={variant} variant={variant}>
              {variant}
            </Chip>
          ))}
        </div>
      </Group>
      <Group title="Input and Textarea">
        <div className="flex flex-col gap-2">
          <Input aria-label="Empty input" />
          <Input aria-label="Input with placeholder" placeholder="Placeholder" />
          <Input aria-label="Invalid input" aria-invalid defaultValue="Invalid value" />
          <Input aria-label="Disabled input" disabled defaultValue="Disabled" />
          <Textarea aria-label="Textarea" placeholder="Textarea" rows={3} />
        </div>
      </Group>
      <Group title="Panel">
        <Panel>
          <PanelHeader eyebrow="Eyebrow" title="Panel title" description="Panel description." />
          <PanelBody>
            <p className="text-body">Panel body.</p>
          </PanelBody>
          <PanelFooter>
            <Button size="sm">Save</Button>
            <Button size="sm" variant="ghost">
              Cancel
            </Button>
          </PanelFooter>
        </Panel>
      </Group>
    </>
  );
}

const ROW_STATES = [
  { name: "default", unread: false, open: false, wrapper: "" },
  { name: "unread", unread: true, open: false, wrapper: "" },
  { name: "open", unread: false, open: true, wrapper: "bg-primary text-primary-foreground" },
  {
    name: "unread + open",
    unread: true,
    open: true,
    wrapper: "bg-primary text-primary-foreground",
  },
] as const;

/** PageHeader is not shown here: it renders the page's h1 and a page has only one. */
export function PatternsShowcase() {
  return (
    <>
      <Group title="Eyebrow">
        <Eyebrow>Summary</Eyebrow>
      </Group>
      <Group title="FormField">
        <FormField id="ds-help" label="With help" help="Helper text under the field.">
          {(describedBy) => <Input id="ds-help" aria-describedby={describedBy} />}
        </FormField>
        <FormField id="ds-error" label="With error" error="Something is wrong.">
          {(describedBy) => <Input id="ds-error" aria-invalid aria-describedby={describedBy} />}
        </FormField>
      </Group>
      <Group title="SectionHeader">
        <SectionHeader
          as="h3"
          title="Section title"
          description="What this section is for."
          action={<Button size="sm">Action</Button>}
        />
      </Group>
      <Group title="Notice">
        <Notice tone="info">Info notice.</Notice>
        <Notice tone="warning">Warning notice.</Notice>
        <Notice tone="danger">Danger notice.</Notice>
      </Group>
      <Group title="EmptyState">
        <EmptyState headingAs="h3" title="Nothing here" description="Plain empty state." />
        <EmptyState framed headingAs="h3" title="Nothing here" description="Framed empty state." />
      </Group>
      <Group title="ListRow">
        {ROW_STATES.map((state) => (
          <ul key={state.name} className="divide-y divide-border">
            <li className={`${state.wrapper} flex flex-col gap-0.5 px-4 py-3`}>
              <ListRow
                open={state.open}
                unread={state.unread}
                sender="Ada Lovelace"
                subject={`Row: ${state.name}`}
                count={3}
                time="10:42"
                snippet="First words of the message…"
                reason="Asks for a decision"
                chips={<Chip variant="accent">Urgent</Chip>}
              />
            </li>
          </ul>
        ))}
      </Group>
    </>
  );
}
