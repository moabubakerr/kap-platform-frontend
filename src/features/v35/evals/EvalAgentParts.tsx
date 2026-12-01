/**
 * The Evaluation tab of an agent: the latest result as a scorecard (pass-rate
 * ring, judge scores, latency, trend) and the runs as a list of compact cards.
 */
import type * as React from 'react';
import { CalendarClock, CheckCircle2, ClipboardList, Gauge, ListChecks, Pencil, ShieldCheck, Sparkles, Tag, Timer, Trash2, TrendingDown, Upload, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DsPill } from '@/engine/ScreenView';
import type { DsStatus } from '@/engine/types';
import { cn } from '@/lib/utils';

export interface Btn {
  l: string;
  f: () => void;
}

const rateTone = (v: number | null | undefined) => (v == null ? 'var(--neutral-500)' : v >= 0.8 ? 'var(--success)' : v >= 0.5 ? 'var(--warning)' : 'var(--danger)');
const pctOf = (v: number | null | undefined) => (v == null ? '—' : `${Math.round(v * 100)}%`);

/** A pass-rate ring: the share passed, in the colour of how good it is. */
export function Ring({ v, size = 96, stroke = 9, label = true }: { v: number | null | undefined; size?: number; stroke?: number; label?: boolean }) {
  const r = (size - stroke) / 2;
  const C = 2 * Math.PI * r;
  const tone = rateTone(v);
  return (
    <span className="relative inline-grid flex-none place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} aria-hidden className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--surface-sunken)" strokeWidth={stroke} />
        {v != null && <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={tone} strokeWidth={stroke} strokeLinecap="round" strokeDasharray={`${C * Math.max(0, Math.min(1, v))} ${C}`} />}
      </svg>
      {label && <span className={cn('absolute font-semibold tabular-nums text-ink-strong', size >= 80 ? 'text-[22px]' : 'text-[11px]')}>{pctOf(v)}</span>}
    </span>
  );
}

export interface HeroProps {
  rate: number | null;
  passed: number;
  total: number;
  set: string;
  when: string;
  regressed?: string;
  judge: { correctness: string; grounding: string; completeness: string } | null;
  p95: string;
  avg: string;
  /** pass rates, oldest first */
  trend: number[];
  open: Btn;
  run?: Btn;
}

function Figure({ icon: I, k, v, sub }: { icon: typeof Gauge; k: string; v: string; sub?: string }) {
  return (
    <div className="flex items-start gap-2.5 rounded-lg bg-surface-sunken px-3 py-2.5">
      <I size={16} className="mt-0.5 flex-none text-ink-muted" />
      <div className="min-w-0">
        <div className="text-[11.5px] text-ink-muted">{k}</div>
        <div className="text-[15px] font-semibold tabular-nums text-ink-strong">{v}</div>
        {sub && <div className="text-[11px] text-ink-subtle">{sub}</div>}
      </div>
    </div>
  );
}

export function EvalHero(p: HeroProps) {
  const max = Math.max(1, p.trend.length);
  return (
    <div className="card grid gap-5 rounded-xl p-5 lg:grid-cols-[auto_minmax(0,1fr)_minmax(0,300px)]">
      {/* the score */}
      <div className="flex items-center gap-4">
        <Ring v={p.rate} size={108} stroke={10} />
        <div className="flex flex-col gap-1">
          <div className="text-[18px] font-semibold text-ink-strong">
            {p.passed} of {p.total} passed
          </div>
          <div className="flex items-center gap-1.5 text-[13px] text-ink-muted">
            <ClipboardList size={14} /> {p.set}
          </div>
          <div className="text-[12.5px] text-ink-subtle">{p.when}</div>
          {p.regressed && (
            <div className="mt-1 inline-flex items-center gap-1.5 text-[12.5px] font-medium text-danger-fg">
              <TrendingDown size={14} /> {p.regressed}
            </div>
          )}
          <div className="mt-2 flex gap-2">
            <Button size="xs" variant="outline" onClick={p.open.f}>
              {p.open.l}
            </Button>
            {p.run && (
              <Button size="xs" onClick={p.run.f}>
                {p.run.l}
              </Button>
            )}
          </div>
        </div>
      </div>
      {/* judge and time */}
      <div className="grid content-start gap-2" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(140px,1fr))' }}>
        {p.judge && (
          <>
            <Figure icon={Sparkles} k="Correctness" v={p.judge.correctness} />
            <Figure icon={ShieldCheck} k="Grounding" v={p.judge.grounding} sub={`Completeness ${p.judge.completeness}`} />
          </>
        )}
        <Figure icon={Timer} k="Answer time (p95)" v={p.p95} sub={`Average ${p.avg}`} />
      </div>
      {/* trend */}
      <div className="flex flex-col gap-2">
        <div className="text-[12px] text-ink-muted">Pass rate over the last {p.trend.length} {p.trend.length === 1 ? 'run' : 'runs'}</div>
        <div className="flex h-[84px] items-end gap-1.5 rounded-lg bg-surface-sunken px-2.5 pb-2 pt-3" role="img" aria-label={`Pass rates: ${p.trend.map(pctOf).join(', ')}`}>
          {p.trend.map((v, i) => (
            <span key={i} title={pctOf(v)} className="flex-1 rounded-t-[3px]" style={{ height: `${Math.max(4, v * 100)}%`, background: rateTone(v), opacity: i === max - 1 ? 1 : 0.55, maxWidth: 28 }} />
          ))}
        </div>
      </div>
    </div>
  );
}

export interface RunItem {
  id: string;
  /** what the run is named by: the test set, or the agent or workflow */
  title: string;
  /** small tag beside the title, e.g. Workflow */
  kind?: string;
  /** the test set, when the title is the agent or workflow */
  set?: string;
  label?: string;
  pill: [DsStatus, string];
  outcome: string;
  rate: number | null;
  judge?: string;
  when: string;
  trigger?: string;
  regressed?: string;
  open: () => void;
}

// ================================================================ publish gate
export interface GateProps {
  version: string;
  ok: boolean;
  /** "Pass rate 33% is below 80%", "Not evaluated: …", "Passed: …" */
  text: string;
  rate: number | null;
  goal: number;
  set?: string;
  open?: Btn;
  evaluate?: Btn;
}

/** Where a workflow draft stands against the pass rate it needs to be published. */
export function GateCard(p: GateProps) {
  const tone = p.ok ? 'var(--success)' : p.rate == null ? 'var(--neutral-500)' : 'var(--warning)';
  return (
    <div className="card flex flex-wrap items-center gap-x-6 gap-y-4 p-5">
      <Ring v={p.rate} size={76} stroke={8} />
      <div className="flex min-w-[240px] flex-1 flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[16px] font-semibold text-ink-strong">Draft {p.version}</span>
          <DsPill p={[p.ok ? 'approved' : 'hold', p.ok ? 'Can be published' : 'Not ready to publish']} />
        </div>
        <div className="text-[13px] text-ink-body">{p.text}</div>
        {/* pass rate against the bar it must clear */}
        <div className="flex flex-col gap-1">
          <div className="relative h-2 w-full max-w-[420px] overflow-visible rounded-full bg-surface-sunken">
            <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${Math.round((p.rate ?? 0) * 100)}%`, background: tone }} />
            <span aria-hidden className="absolute -top-1 h-4 w-0.5 rounded bg-ink-strong" style={{ left: `calc(${Math.round(p.goal * 100)}% - 1px)` }} />
          </div>
          <div className="flex max-w-[420px] justify-between text-[11.5px] text-ink-muted">
            <span>{p.set ? `Pass rate on ${p.set}` : 'Pass rate'}</span>
            <span>Needs {Math.round(p.goal * 100)}%</span>
          </div>
        </div>
      </div>
      {(p.open || p.evaluate) && (
        <div className="flex flex-wrap gap-2">
          {p.open && (
            <Button size="sm" variant="quiet" onClick={p.open.f}>
              {p.open.l}
            </Button>
          )}
          {p.evaluate && (
            <Button size="sm" onClick={p.evaluate.f}>
              {p.evaluate.l}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

// ================================================================ questions of a test set
export interface CaseItem {
  id: string;
  n: number;
  q: string;
  tags: string[];
  expected: string;
  facts: string[];
  not: string[];
  edit?: () => void;
  del?: () => void;
}

const Empty = ({ icon: I, text, children }: { icon: typeof Gauge; text: string; children?: React.ReactNode }) => (
  <div className="card flex flex-col items-center gap-3 px-5 py-10 text-center text-[13px] text-ink-muted">
    <I size={22} className="text-ink-subtle" />
    {text}
    {children && <div className="flex gap-2">{children}</div>}
  </div>
);

const IconBtn = ({ label, onClick, icon: I, danger }: { label: string; onClick: () => void; icon: typeof Gauge; danger?: boolean }) => (
  <button type="button" onClick={onClick} aria-label={label} title={label} className={cn('rounded-md p-1.5 text-ink-muted transition-colors hover:bg-surface-hover', danger ? 'hover:text-danger-fg' : 'hover:text-ink-strong')}>
    <I size={14} />
  </button>
);

/** The questions of a test set as cards: question, reference answer, key facts, tags. */
export function CaseList({ items, empty, add, imp }: { items: CaseItem[]; empty: string; add?: Btn; imp?: Btn }) {
  if (!items.length)
    return (
      <Empty icon={ListChecks} text={empty}>
        {add && (
          <Button size="xs" onClick={add.f}>
            {add.l}
          </Button>
        )}
        {imp && (
          <Button size="xs" variant="outline" onClick={imp.f}>
            <Upload size={13} /> {imp.l}
          </Button>
        )}
      </Empty>
    );
  return (
    <ol className="m-0 flex list-none flex-col gap-3 p-0">
      {items.map((x) => (
        <li key={x.id} className="card group flex gap-4 p-5">
          <span className="grid h-7 w-7 flex-none place-items-center rounded-full bg-brand-tint text-[12.5px] font-semibold tabular-nums text-brand">{x.n}</span>
          <div className="flex min-w-0 flex-1 flex-col gap-2.5">
            <div className="flex items-start gap-3">
              <div className="min-w-0 flex-1 text-[14.5px] font-semibold leading-snug text-ink-strong">{x.q}</div>
              {(x.edit || x.del) && (
                <div className="-mr-1.5 -mt-1 flex flex-none opacity-60 transition-opacity group-hover:opacity-100">
                  {x.edit && <IconBtn label="Edit question" icon={Pencil} onClick={x.edit} />}
                  {x.del && <IconBtn label="Delete question" icon={Trash2} onClick={x.del} danger />}
                </div>
              )}
            </div>
            {x.expected ? (
              <div className="border-l-2 border-line pl-3 text-[13.5px] leading-relaxed text-ink-body">{x.expected}</div>
            ) : (
              <div className="text-[13px] italic text-ink-subtle">No reference answer: only the key facts are checked.</div>
            )}
            {(x.facts.length > 0 || x.not.length > 0 || x.tags.length > 0) && (
              <div className="flex flex-wrap items-center gap-1.5">
                {x.facts.map((f) => (
                  <span key={'f' + f} className="inline-flex items-center gap-1 rounded-full bg-success-bg px-2.5 py-0.5 text-[12px] font-medium text-success-fg">
                    <CheckCircle2 size={11} /> {f}
                  </span>
                ))}
                {x.not.map((f) => (
                  <span key={'n' + f} className="inline-flex items-center gap-1 rounded-full bg-danger-bg px-2.5 py-0.5 text-[12px] font-medium text-danger-fg">
                    <XCircle size={11} /> not {f}
                  </span>
                ))}
                {x.tags.map((t) => (
                  <span key={'t' + t} className="inline-flex items-center gap-1 rounded-full bg-surface-sunken px-2.5 py-0.5 text-[12px] text-ink-muted">
                    <Tag size={11} /> {t}
                  </span>
                ))}
              </div>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}

// ================================================================ automatic runs
export interface SchedItem {
  id: string;
  set: string;
  target: string;
  when: string;
  next: string;
  last?: { pill: [DsStatus, string]; when: string; open: () => void };
  edit?: () => void;
  del?: () => void;
}

export function SchedList({ items, empty, add }: { items: SchedItem[]; empty: string; add?: Btn }) {
  if (!items.length)
    return (
      <Empty icon={CalendarClock} text={empty}>
        {add && (
          <Button size="xs" variant="outline" onClick={add.f}>
            {add.l}
          </Button>
        )}
      </Empty>
    );
  return (
    <ul className="card m-0 flex list-none flex-col p-0">
      {items.map((s, i) => (
        <li key={s.id} className={cn('flex flex-wrap items-center gap-4 px-5 py-3.5', i > 0 && 'border-t border-line-subtle')}>
          <span aria-hidden className="grid h-9 w-9 flex-none place-items-center rounded-lg bg-info-bg text-info">
            <CalendarClock size={17} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[14px] font-semibold text-ink-strong">
              {s.set} <span className="font-normal text-ink-muted">→ {s.target}</span>
            </span>
            <span className="mt-0.5 block text-[12.5px] text-ink-muted">
              {s.when} · next: {s.next}
            </span>
          </span>
          {s.last ? (
            <button type="button" onClick={s.last.open} className="flex flex-col items-end gap-1 rounded-md px-2 py-1 hover:bg-surface-hover">
              <DsPill p={s.last.pill} />
              <span className="text-[11.5px] text-ink-muted">Last run {s.last.when}</span>
            </button>
          ) : (
            <span className="text-[12px] text-ink-subtle">Not run yet</span>
          )}
          {(s.edit || s.del) && (
            <span className="flex">
              {s.edit && <IconBtn label="Edit automatic run" icon={Pencil} onClick={s.edit} />}
              {s.del && <IconBtn label="Delete automatic run" icon={Trash2} onClick={s.del} danger />}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Runs as compact cards: ring, test set, outcome, judge, when. */
export function RunList({ runs, empty, run }: { runs: RunItem[]; empty: string; run?: Btn }) {
  if (!runs.length)
    return (
      <div className="card flex flex-col items-center gap-3 rounded-xl px-5 py-10 text-center text-[13px] text-ink-muted">
        <ClipboardList size={22} className="text-ink-subtle" />
        {empty}
        {run && (
          <Button size="xs" variant="outline" onClick={run.f}>
            {run.l}
          </Button>
        )}
      </div>
    );
  return (
    <ul className="card m-0 flex list-none flex-col rounded-xl p-0">
      {runs.map((r, i) => (
        <li key={r.id}>
          <button type="button" onClick={r.open} className={cn('flex w-full items-center gap-4 px-5 py-3.5 text-left transition-colors hover:bg-surface-hover', i > 0 && 'border-t border-line-subtle')}>
            <Ring v={r.rate} size={44} stroke={5} />
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-2">
                <span className="text-[14px] font-semibold text-ink-strong">{r.title}</span>
                {r.kind && <span className="rounded-full border border-line-subtle px-2 py-px text-[11px] text-ink-muted">{r.kind}</span>}
              </span>
              <span className="mt-0.5 block text-[12.5px] text-ink-muted">
                {[r.set, r.label, r.outcome, r.judge ? `correctness ${r.judge}` : ''].filter(Boolean).join(' · ')}
              </span>
              {r.regressed && <span className="mt-0.5 block text-[12px] text-danger-fg">{r.regressed}</span>}
            </span>
            <span className="flex flex-none flex-col items-end gap-1">
              <DsPill p={r.pill} />
              <span className="text-[11.5px] text-ink-muted">
                {r.when}
                {r.trigger ? ` · ${r.trigger}` : ''}
              </span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
