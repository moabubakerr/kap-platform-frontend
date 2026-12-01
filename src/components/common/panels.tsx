/**
 * Panels shared by detail pages: a titled list of facts (icon, label, value,
 * actions), a list of linked items (agents, datasets) and a two-column split.
 */
import * as React from 'react';
import type { LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DsPill } from '@/engine/ScreenView';
import type { DsStatus } from '@/engine/types';
import { cn } from '@/lib/utils';

export interface PanelBtn {
  l: string;
  f: () => void;
  v?: 'primary' | 'outline' | 'ghost' | 'danger';
}

export const PanelBtns = ({ acts }: { acts?: PanelBtn[] }) =>
  acts && acts.length ? (
    <span className="flex flex-none flex-wrap gap-1.5">
      {acts.map((a) => (
        <Button key={a.l} type="button" size="xs" variant={a.v === 'primary' ? 'primary' : a.v === 'danger' ? 'danger' : a.v === 'ghost' ? 'quiet' : 'outline'} onClick={a.f}>
          {a.l}
        </Button>
      ))}
    </span>
  ) : null;

export const IconTile = ({ icon: I, tone = 'var(--brand)', size = 36 }: { icon: LucideIcon; tone?: string; size?: number }) => (
  <span aria-hidden className="grid flex-none place-items-center rounded-lg" style={{ width: size, height: size, background: `color-mix(in srgb, ${tone} 13%, transparent)`, color: tone }}>
    <I size={Math.round(size * 0.47)} strokeWidth={1.75} />
  </span>
);

export interface PanelFact {
  icon: LucideIcon;
  tone?: string;
  label: string;
  value: string;
  sub?: string;
  mono?: boolean;
  acts?: PanelBtn[];
}

/** A titled card of facts, one row each: icon, label, value, a short line, actions. */
export function FactsPanel({ title, facts, head }: { title: string; facts: PanelFact[]; head?: PanelBtn[] }) {
  return (
    <section className="card p-5">
      <div className="flex items-center justify-between gap-3">
        <h3 className="m-0 text-[15px] font-semibold text-ink-strong">{title}</h3>
        <PanelBtns acts={head} />
      </div>
      <div className="mt-1 divide-y divide-line-subtle">
        {facts.map((f) => (
          <div key={f.label} className="flex items-start gap-3 py-3">
            <IconTile icon={f.icon} tone={f.tone} />
            <div className="min-w-0 flex-1">
              <div className="text-[12px] text-ink-muted">{f.label}</div>
              <div className={cn('mt-0.5 text-[13.5px] text-ink-strong [overflow-wrap:anywhere]', f.mono && 'font-mono text-[13px]')}>{f.value}</div>
              {f.sub && <div className="mt-0.5 text-[12px] text-ink-muted">{f.sub}</div>}
            </div>
            <PanelBtns acts={f.acts} />
          </div>
        ))}
      </div>
    </section>
  );
}

export interface LinkItem {
  key: string;
  name: string;
  sub?: string;
  pill?: [DsStatus, string];
  side?: string;
  open?: () => void;
}

/** A titled card listing linked things (agents, datasets): click one to open it. */
export function LinkList({ title, icon, tone, items, empty }: { title: string; icon: LucideIcon; tone?: string; items: LinkItem[]; empty: string }) {
  return (
    <section className="card flex flex-col">
      <div className="flex items-center gap-2 px-5 pb-2 pt-5">
        <h3 className="m-0 text-[15px] font-semibold text-ink-strong">{title}</h3>
        <span className="rounded-full bg-surface-sunken px-2 text-[12px] tabular-nums text-ink-muted">{items.length}</span>
      </div>
      {items.length ? (
        <ul className="m-0 list-none p-0">
          {items.map((a) => (
            <li key={a.key}>
              <button type="button" disabled={!a.open} onClick={a.open} className="flex w-full items-center gap-3 border-t border-line-subtle px-5 py-3 text-left transition-colors enabled:hover:bg-surface-hover">
                <IconTile icon={icon} tone={tone} />
                <span className="min-w-0 flex-1">
                  <span className="ellipsis block font-mono text-[13.5px] font-semibold text-ink-strong">{a.name}</span>
                  {a.sub && <span className="line-clamp-2 text-[12.5px] text-ink-muted">{a.sub}</span>}
                </span>
                {(a.pill || a.side) && (
                  <span className="flex flex-none flex-col items-end gap-1">
                    {a.pill && <DsPill p={a.pill} />}
                    {a.side && <span className="text-[11.5px] text-ink-muted">{a.side}</span>}
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <div className="px-5 py-10 text-center text-[13px] text-ink-muted">{empty}</div>
      )}
    </section>
  );
}

export interface CheckItem {
  label: string;
  /** ok: passed; warn: needs attention; na: not reported */
  state: 'ok' | 'warn' | 'na';
  value: string;
  detail?: string;
  act?: PanelBtn;
}
const CHECK_TONE = { ok: 'var(--success)', warn: 'var(--warning)', na: 'var(--neutral-500)' } as const;

/** Checks with a result each: passed, needs attention, or not reported. */
export function ChecksList({ items, icons }: { items: CheckItem[]; icons: Record<CheckItem['state'], LucideIcon> }) {
  return (
    <ul className="card m-0 list-none p-0">
      {items.map((c, i) => (
        <li key={c.label} className={cn('flex flex-wrap items-center gap-3 px-5 py-3.5', i > 0 && 'border-t border-line-subtle')}>
          <IconTile icon={icons[c.state]} tone={CHECK_TONE[c.state]} />
          <span className="min-w-0 flex-1">
            <span className="block text-[14px] font-semibold text-ink-strong">{c.label}</span>
            {c.detail && <span className="block text-[12.5px] text-ink-muted">{c.detail}</span>}
          </span>
          <span className={cn('text-[13px] font-semibold', c.state === 'ok' ? 'text-success-fg' : c.state === 'warn' ? 'text-warning-fg' : 'text-ink-subtle')}>{c.value}</span>
          <PanelBtns acts={c.act ? [c.act] : undefined} />
        </li>
      ))}
    </ul>
  );
}

/** Processing steps in order, as numbered cards joined by a line. */
export function StepChain({ steps, empty = 'No steps.', numbered = true }: { steps: { title: string; detail?: string; tag?: string }[]; empty?: string; numbered?: boolean }) {
  if (!steps.length) return <div className="card px-5 py-8 text-center text-[13px] text-ink-muted">{empty}</div>;
  return (
    <ol className="card m-0 list-none p-5">
      {steps.map((s, i) => (
        <li key={i} className="relative flex gap-3.5 pb-4 last:pb-0">
          {i < steps.length - 1 && <span aria-hidden className="absolute left-[13px] top-8 h-[calc(100%-24px)] w-px bg-line" />}
          <span className="relative z-[1] grid h-7 w-7 flex-none place-items-center rounded-full bg-brand-tint text-[12.5px] font-semibold text-brand">{numbered ? i + 1 : <span className="h-2 w-2 rounded-full bg-brand" />}</span>
          <div className="min-w-0 flex-1 pt-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[14px] font-semibold text-ink-strong">{s.title}</span>
              {s.tag && <span className="rounded-full border border-line-subtle px-2 py-px text-[11px] text-ink-muted">{s.tag}</span>}
            </div>
            {s.detail && <div className="mt-0.5 text-[12.5px] text-ink-muted">{s.detail}</div>}
          </div>
        </li>
      ))}
    </ol>
  );
}

/** Two panels side by side on wide screens. */
export const Split = ({ children, wide = 'left' }: { children: React.ReactNode; wide?: 'left' | 'right' }) => (
  <div className={cn('grid gap-4', wide === 'left' ? 'lg:grid-cols-[minmax(0,6fr)_minmax(0,5fr)]' : 'lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]')}>{children}</div>
);
