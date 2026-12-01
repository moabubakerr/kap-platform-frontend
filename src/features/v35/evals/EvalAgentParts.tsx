/**
 * The Evaluation tab of an agent: the latest result as a scorecard (pass-rate
 * ring, judge scores, latency, trend) and the runs as a list of compact cards.
 */
import { ClipboardList, Gauge, ShieldCheck, Sparkles, Timer, TrendingDown } from 'lucide-react';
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
  set: string;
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
                <span className="text-[14px] font-semibold text-ink-strong">{r.set}</span>
                {r.label && <span className="text-[12.5px] text-ink-muted">· {r.label}</span>}
              </span>
              <span className="mt-0.5 block text-[12.5px] text-ink-muted">
                {r.outcome}
                {r.judge ? ` · correctness ${r.judge}` : ''}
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
