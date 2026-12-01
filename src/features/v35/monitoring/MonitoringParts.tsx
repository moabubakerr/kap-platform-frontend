/**
 * Monitoring & Insights on a live tenant: the questions as a feed, the load
 * per agent and the most common failure reasons.
 */
import { CheckCircle2, ChevronRight, CircleDashed, Sparkles, XCircle } from 'lucide-react';
import type { Job } from '@/types';
import { friendlyError } from '@/lib/friendlyError';
import { cn } from '@/lib/utils';

const reasonOf = (j: Job) => friendlyError(j.reason || 'Failed').split('\nDetails:')[0];

/** Each question: result mark, question, agent and caller, model calls, error, when and how long. */
export function JobFeed({ jobs, open, empty, traces }: { jobs: Job[]; open: (id: string) => void; empty: string; traces?: boolean }) {
  if (!jobs.length) return <div className="card px-5 py-10 text-center text-[13px] text-ink-muted">{empty}</div>;
  return (
    <ul className="card m-0 list-none p-0">
      {jobs.map((j, i) => (
        <li key={j.id}>
          <button type="button" onClick={() => open(j.id)} className={cn('group flex w-full items-start gap-3 px-5 py-3 text-left transition-colors hover:bg-surface-hover', i > 0 && 'border-t border-line-subtle')}>
            <span className="mt-0.5 flex-none">
              {j.status === 'succeeded' ? <CheckCircle2 size={16} className="text-success" /> : j.status === 'failed' ? <XCircle size={16} className="text-danger-fg" /> : <CircleDashed size={16} className="text-info" />}
            </span>
            <span className="min-w-0 flex-1">
              <span className="line-clamp-2 text-[13.5px] text-ink-strong">{j.question || '(no question)'}</span>
              <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[12px] text-ink-muted">
                <span className="font-mono">{j.agent}</span>
                {j.user && <span>· {j.user}</span>}
                {j.traceStatus === 'linked' && (
                  <span className="inline-flex items-center gap-1">
                    · <Sparkles size={11} /> {j.traceCalls} model {j.traceCalls === 1 ? 'call' : 'calls'}
                  </span>
                )}
                {traces && <span className="font-mono">· {j.id}</span>}
              </span>
              {j.status === 'failed' && <span className="mt-0.5 block text-[12px] text-danger-fg">{reasonOf(j)}</span>}
            </span>
            <span className="flex flex-none flex-col items-end text-[12px] text-ink-muted">
              <span title={j.abs}>{j.rel}</span>
              <span className="tabular-nums">{j.duration}</span>
            </span>
            <ChevronRight size={15} className="mt-0.5 flex-none text-ink-subtle group-hover:text-ink-strong" />
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Questions per agent, with failures and the median answer time. */
export function AgentLoad({ jobs, open }: { jobs: Job[]; open: (agent: string) => void }) {
  const by = new Map<string, Job[]>();
  for (const j of jobs) by.set(j.agent, [...(by.get(j.agent) ?? []), j]);
  const rows = [...by.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 6);
  const top = Math.max(1, ...rows.map(([, js]) => js.length));
  const med = (js: Job[]) => {
    const xs = js.filter((j) => j.status === 'succeeded').map((j) => j.durationS).sort((a, b) => a - b);
    return xs.length ? xs[Math.floor(xs.length / 2)] : null;
  };
  if (!rows.length) return <div className="px-5 pb-6 pt-2 text-[13px] text-ink-muted">No questions yet.</div>;
  return (
    <ul className="m-0 flex list-none flex-col gap-3.5 px-5 pb-5 pt-2">
      {rows.map(([a, js]) => {
        const bad = js.filter((j) => j.status === 'failed').length;
        const m = med(js);
        return (
          <li key={a}>
            <button type="button" onClick={() => open(a)} className="group flex w-full flex-col gap-1.5 text-left">
              <span className="flex items-baseline justify-between gap-2">
                <span className="ellipsis font-mono text-[13px] font-semibold text-ink-strong group-hover:text-brand">{a}</span>
                <span className="flex-none text-[12px] tabular-nums text-ink-muted">
                  {js.length}
                  {bad ? <span className="text-danger-fg"> · {bad} failed</span> : null}
                  {m != null ? ` · ${m < 60 ? `${m.toFixed(1)} s` : `${Math.round(m / 60)} min`}` : ''}
                </span>
              </span>
              <span className="flex h-2 gap-[2px] overflow-hidden rounded-full bg-surface-sunken">
                <span className="h-full rounded-l-full" style={{ width: `${((js.length - bad) / top) * 100}%`, background: 'var(--brand)' }} />
                {bad > 0 && <span className="h-full" style={{ width: `${(bad / top) * 100}%`, background: 'var(--danger)' }} />}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** The most common reasons questions failed, with how often. */
export function FailureReasons({ jobs, open }: { jobs: Job[]; open: (id: string) => void }) {
  const failed = jobs.filter((j) => j.status === 'failed');
  const by = new Map<string, Job[]>();
  for (const j of failed) by.set(reasonOf(j), [...(by.get(reasonOf(j)) ?? []), j]);
  const rows = [...by.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 5);
  if (!rows.length)
    return (
      <div className="flex items-center gap-2 px-5 pb-6 pt-2 text-[13px] text-success-fg">
        <CheckCircle2 size={16} /> No failures.
      </div>
    );
  return (
    <ul className="m-0 list-none p-0">
      {rows.map(([r, js]) => (
        <li key={r}>
          <button type="button" onClick={() => open(js[0].id)} className="flex w-full items-start gap-3 border-t border-line-subtle px-5 py-3 text-left hover:bg-surface-hover">
            <span className="grid h-6 min-w-[24px] flex-none place-items-center rounded-full bg-danger-bg px-1.5 text-[12px] font-semibold tabular-nums text-danger-fg">{js.length}</span>
            <span className="min-w-0 flex-1">
              <span className="line-clamp-2 text-[13px] text-ink-strong">{r}</span>
              <span className="text-[12px] text-ink-muted">Latest {js[0].rel} · {[...new Set(js.map((j) => j.agent))].join(', ')}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
