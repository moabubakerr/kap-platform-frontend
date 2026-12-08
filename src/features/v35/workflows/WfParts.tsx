/**
 * Panels of a workflow's Overview, Versions and Metrics tabs: the setup as a
 * list of facts with icons, the agents as cards, release progress as a stepper,
 * versions as a timeline and runs as a feed.
 */
import * as React from 'react';
import type { LucideIcon } from 'lucide-react';
import { Bot, CheckCircle2, Circle, CircleDashed, Clock, GitBranch, Play, ShieldAlert, Target, Timer, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DsPill } from '@/engine/ScreenView';
import type { DsStatus } from '@/engine/types';
import { cn } from '@/lib/utils';

export interface Btn {
  l: string;
  f: () => void;
  v?: 'primary' | 'outline' | 'ghost' | 'danger';
}
const Btns = ({ acts }: { acts?: Btn[] }) =>
  acts && acts.length ? (
    <span className="flex flex-wrap gap-1.5">
      {acts.map((a) => (
        <Button key={a.l} type="button" size="xs" variant={a.v === 'primary' ? 'primary' : a.v === 'danger' ? 'danger' : a.v === 'ghost' ? 'quiet' : 'outline'} onClick={a.f}>
          {a.l}
        </Button>
      ))}
    </span>
  ) : null;

const Tile = ({ icon: I, tone = 'var(--brand)' }: { icon: LucideIcon; tone?: string }) => (
  <span aria-hidden className="grid h-9 w-9 flex-none place-items-center rounded-lg" style={{ background: `color-mix(in srgb, ${tone} 13%, transparent)`, color: tone }}>
    <I size={17} strokeWidth={1.75} />
  </span>
);

// ================================================================ overview
export const FACT_ICON = { purpose: Target, life: GitBranch, entry: Play, mode: GitBranch, ops: ShieldAlert, fail: ShieldAlert, limits: Timer } as const;
export interface Fact {
  icon: keyof typeof FACT_ICON;
  label: string;
  value: string;
  sub?: string;
  tone?: string;
  acts?: Btn[];
}

/** What the workflow is and how it runs: one row per fact, each with an icon. */
export function FactsPanel({ title, facts, head }: { title: string; facts: Fact[]; head?: Btn[] }) {
  return (
    <section className="card p-5">
      <div className="flex items-center justify-between gap-3">
        <h3 className="m-0 text-[15px] font-semibold text-ink-strong">{title}</h3>
        <Btns acts={head} />
      </div>
      <div className="mt-1 divide-y divide-line-subtle">
        {facts.map((f) => (
          <div key={f.label} className="flex items-start gap-3 py-3">
            <Tile icon={FACT_ICON[f.icon]} tone={f.tone} />
            <div className="min-w-0 flex-1">
              <div className="text-[12px] text-ink-muted">{f.label}</div>
              <div className="mt-0.5 text-[13.5px] text-ink-strong">{f.value}</div>
              {f.sub && <div className="mt-0.5 text-[12px] text-ink-muted">{f.sub}</div>}
            </div>
            <Btns acts={f.acts} />
          </div>
        ))}
      </div>
    </section>
  );
}

export interface AgentItem {
  name: string;
  role: string;
  version: string;
  pill: [DsStatus, string];
  open?: () => void;
}

export function AgentCards({ items, empty }: { items: AgentItem[]; empty: string }) {
  return (
    <section className="card flex flex-col">
      <div className="flex items-center gap-2 px-5 pb-2 pt-5">
        <h3 className="m-0 text-[15px] font-semibold text-ink-strong">Agents in this workflow</h3>
        <span className="rounded-full bg-surface-sunken px-2 text-[12px] tabular-nums text-ink-muted">{items.length}</span>
      </div>
      {items.length ? (
        <ul className="m-0 list-none p-0">
          {items.map((a) => (
            <li key={a.name}>
              <button type="button" disabled={!a.open} onClick={a.open} className="flex w-full items-center gap-3 border-t border-line-subtle px-5 py-3 text-left transition-colors enabled:hover:bg-surface-hover">
                <Tile icon={Bot} />
                <span className="min-w-0 flex-1">
                  <span className="ellipsis block font-mono text-[13.5px] font-semibold text-ink-strong">{a.name}</span>
                  <span className="line-clamp-2 text-[12.5px] text-ink-muted">{a.role}</span>
                </span>
                <span className="flex flex-none flex-col items-end gap-1">
                  <DsPill p={a.pill} />
                  <span className="text-[11.5px] text-ink-muted">{a.version}</span>
                </span>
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

// ================================================================ versions
export interface StepItem {
  label: string;
  state: 'done' | 'next' | 'fail' | 'todo' | 'wait' | 'na';
  pill: [DsStatus, string];
  detail: string;
  acts?: Btn[];
}
const STEP_MARK = {
  done: <CheckCircle2 size={18} className="text-success" />,
  fail: <XCircle size={18} className="text-danger-fg" />,
  next: <CircleDashed size={18} className="text-brand" />,
  wait: <Clock size={18} className="text-warning-fg" />,
  todo: <Circle size={18} className="text-ink-subtle" />,
  na: <Circle size={18} className="text-ink-subtle" />,
};

/** Release (or correction) progress of the open draft as a vertical stepper. */
export function Stepper({ steps }: { steps: StepItem[] }) {
  return (
    <ol className="card m-0 list-none p-5">
      {steps.map((s, i) => (
        <li key={i} className="relative flex gap-3.5 pb-5 last:pb-0">
          {i < steps.length - 1 && <span aria-hidden className={cn('absolute left-[8.5px] top-6 h-[calc(100%-20px)] w-px', s.state === 'done' ? 'bg-success' : 'bg-line')} />}
          <span className="relative z-[1] mt-px flex-none bg-surface">{STEP_MARK[s.state]}</span>
          <div className="flex min-w-0 flex-1 flex-wrap items-start gap-x-4 gap-y-2">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className={cn('text-[14px] font-semibold', s.state === 'todo' || s.state === 'na' ? 'text-ink-muted' : 'text-ink-strong')}>{s.label}</span>
                <DsPill p={s.pill} />
              </div>
              <div className="mt-0.5 text-[12.5px] text-ink-muted">{s.detail}</div>
            </div>
            <Btns acts={s.acts} />
          </div>
        </li>
      ))}
    </ol>
  );
}

export interface VersionItem {
  v: string;
  pill: [DsStatus, string];
  by: string;
  note: string;
  gate: [DsStatus, string];
  current?: boolean;
  acts?: Btn[];
}

/** Versions, newest first, as a timeline. */
export function VersionList({ items }: { items: VersionItem[] }) {
  return (
    <ol className="card m-0 list-none p-0">
      {items.map((x, i) => (
        <li key={x.v} className={cn('flex flex-wrap items-center gap-4 px-5 py-4', i > 0 && 'border-t border-line-subtle', x.current && 'bg-brand-tint/40')}>
          <span className={cn('grid h-10 w-12 flex-none place-items-center rounded-lg font-mono text-[13px] font-semibold', x.current ? 'bg-brand text-white' : 'bg-surface-sunken text-ink-strong')}>{x.v}</span>
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-2">
              <DsPill p={x.pill} />
              <span className="text-[12px] text-ink-muted">Evaluation</span>
              <DsPill p={x.gate} />
            </span>
            <span className="mt-1 block text-[13px] text-ink-body">{x.note || <span className="italic text-ink-subtle">No change note</span>}</span>
            <span className="block text-[12px] text-ink-muted">{x.by}</span>
          </span>
          <Btns acts={x.acts} />
        </li>
      ))}
    </ol>
  );
}

// ================================================================ metrics
export interface RunRow {
  id: string;
  q: string;
  sub: string;
  st: 'ok' | 'bad' | 'busy' | 'wait';
  pill: [DsStatus, string];
  reason?: string;
  when: string;
  open: () => void;
  replay?: () => void;
}

export function WfRunFeed({ items, empty }: { items: RunRow[]; empty: string }) {
  if (!items.length) return <div className="card px-5 py-10 text-center text-[13px] text-ink-muted">{empty}</div>;
  return (
    <ul className="card m-0 list-none p-0">
      {items.map((r, i) => (
        <li key={r.id} className={cn('group flex items-center gap-3 px-5 py-3 transition-colors hover:bg-surface-hover', i > 0 && 'border-t border-line-subtle')}>
          <span className="flex-none">
            {r.st === 'ok' ? <CheckCircle2 size={16} className="text-success" /> : r.st === 'bad' ? <XCircle size={16} className="text-danger-fg" /> : r.st === 'wait' ? <Clock size={16} className="text-warning-fg" /> : <CircleDashed size={16} className="text-ink-subtle" />}
          </span>
          <button type="button" onClick={r.open} className="min-w-0 flex-1 text-left">
            <span className="line-clamp-1 text-[13.5px] text-ink-strong">{r.q}</span>
            <span className="block text-[12px] text-ink-muted">
              {r.sub}
              {r.reason ? <span className="text-danger-fg"> · {r.reason}</span> : null}
            </span>
          </button>
          <span className="flex-none text-[11.5px] text-ink-muted">{r.when}</span>
          {r.replay && (
            <Button type="button" size="xs" variant="quiet" onClick={r.replay} className="opacity-60 group-hover:opacity-100">
              Show on canvas
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Two panels side by side on wide screens. */
export const Split = ({ children }: { children: React.ReactNode }) => <div className="grid gap-4 lg:grid-cols-[minmax(0,6fr)_minmax(0,5fr)]">{children}</div>;
