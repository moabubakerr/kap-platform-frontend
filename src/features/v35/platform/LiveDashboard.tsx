/**
 * The live tenant's home: headline figures that link to their pages, questions
 * per day, the busiest agents, recent failures, the latest evaluations, runs
 * waiting for a person and the steps to build an assistant (done ones ticked).
 */
import * as React from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Activity, ArrowRight, Bot, CheckCircle2, CircleX, ClipboardCheck, Clock, FlaskConical, MessagesSquare, Plus, Search, Timer, UserCheck, type LucideIcon,
} from 'lucide-react';
import { fetchAgents, fetchJobs, relTime, type PlatformJob } from '@/api/platformLive';
import { listWfRuns } from '@/api/platformWf';
import { listEvalRuns } from '@/api/platformEval';
import { useBase, useOpenPalette } from '@/app/shell/AppShell';
import { friendlyError } from '@/lib/friendlyError';
import { cn } from '@/lib/utils';
import { Ring } from '@/features/v35/evals/EvalAgentParts';

const DAY = 86_400_000;
const fmtS = (ms: number | null) => (ms == null ? '—' : ms < 60_000 ? `${(Math.round(ms / 100) / 10).toFixed(1)} s` : `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s`);
const quant = (xs: number[], q: number) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * (s.length - 1) + 0.5))];
};

/** A figure that links to where it comes from. */
function Kpi({ to, icon: I, tone, k, v, d, alert }: { to: string; icon: LucideIcon; tone: string; k: string; v: string; d: string; alert?: boolean }) {
  return (
    <Link to={to} className="card group flex items-start gap-3.5 px-4 py-4 transition-all hover:-translate-y-0.5 hover:shadow-[0_8px_24px_-12px_rgba(0,0,0,.25)] focus-visible:shadow-focus focus-visible:outline-none">
      <span aria-hidden className="grid h-10 w-10 flex-none place-items-center rounded-lg" style={{ background: `color-mix(in srgb, ${tone} 13%, transparent)`, color: tone }}>
        <I size={19} strokeWidth={1.75} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[12.5px] text-ink-muted">{k}</span>
        <span className={cn('block text-[24px] font-semibold leading-tight tabular-nums', alert ? 'text-danger-fg' : 'text-ink-strong')}>{v}</span>
        <span className="ellipsis block text-[12px] text-ink-muted">{d}</span>
      </span>
    </Link>
  );
}

const Panel = ({ title, to, link, children, className }: { title: string; to?: string; link?: string; children: React.ReactNode; className?: string }) => (
  <section className={cn('card flex min-w-0 flex-col', className)}>
    <div className="flex items-center justify-between gap-3 px-5 pb-2 pt-4">
      <h2 className="m-0 text-[15px] font-semibold text-ink-strong">{title}</h2>
      {to && (
        <Link to={to} className="inline-flex items-center gap-1 text-[12.5px] font-medium text-brand hover:underline">
          {link ?? 'View all'} <ArrowRight size={13} />
        </Link>
      )}
    </div>
    {children}
  </section>
);

const Empty = ({ children }: { children: React.ReactNode }) => <div className="px-5 pb-6 pt-3 text-[13px] text-ink-muted">{children}</div>;

export interface DayCount {
  label: string;
  full: string;
  ok: number;
  bad: number;
  other: number;
}

/** The last `n` days (oldest first) with the items counted by state; `at` gives an item's time, or null to skip it. */
export function countByDay<T>(items: T[], at: (x: T) => number | null, state: (x: T) => 'ok' | 'bad' | 'other', n = 7, now = Date.now()): DayCount[] {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  return Array.from({ length: n }, (_, i) => {
    const d0 = start.getTime() - (n - 1 - i) * DAY;
    const xs = items.filter((x) => {
      const t = at(x);
      return t != null && t >= d0 && t < d0 + DAY;
    });
    const dt = new Date(d0);
    return {
      label: i === n - 1 ? 'Today' : dt.toLocaleDateString('en-GB', n > 7 ? { day: 'numeric', month: 'short' } : { weekday: 'short' }),
      full: dt.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' }),
      ok: xs.filter((x) => state(x) === 'ok').length,
      bad: xs.filter((x) => state(x) === 'bad').length,
      other: xs.filter((x) => state(x) === 'other').length,
    };
  });
}

/** Items per day, ok and failed stacked; hover a bar for its numbers. */
export function DayBars({ days, labels = ['Answered', 'Failed', 'Other'] }: { days: DayCount[]; labels?: [string, string, string] }) {
  const [hover, setHover] = React.useState<number | null>(null);
  const max = Math.max(1, ...days.map((d) => d.ok + d.bad + d.other));
  const H = 150;
  return (
    <div className="flex flex-col gap-3 px-5 pb-4">
      <div className="flex items-center gap-4 text-[12px] text-ink-muted">
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: 'var(--success)' }} />{labels[0]}</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: 'var(--danger)' }} />{labels[1]}</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: 'var(--neutral-300, #cfc8ca)' }} />{labels[2]}</span>
      </div>
      <div className="relative flex items-end gap-3 border-b border-line-subtle" style={{ height: H }} role="img" aria-label={days.map((d) => `${d.full}: ${d.ok} ${labels[0].toLowerCase()}, ${d.bad} ${labels[1].toLowerCase()}`).join('; ')}>
        {/* recessive grid */}
        {[0.5, 1].map((g) => (
          <span key={g} aria-hidden className="absolute inset-x-0 border-t border-dashed border-line-subtle" style={{ bottom: H * g }} />
        ))}
        {days.map((d, i) => {
          const tot = d.ok + d.bad + d.other;
          const seg = (n: number, c: string, top: boolean) => (n ? <span className={cn('w-full', top && 'rounded-t-[4px]')} style={{ height: (n / max) * (H - 18), background: c }} /> : null);
          const order = [['bad', d.bad, 'var(--danger)'], ['other', d.other, 'var(--neutral-300, #cfc8ca)'], ['ok', d.ok, 'var(--success)']] as const;
          const topKey = order.find(([, n]) => n > 0)?.[0];
          return (
            <div key={d.full} className="relative flex h-full flex-1 flex-col items-center justify-end" onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
              {tot > 0 && <span className="mb-1 text-[11px] font-semibold tabular-nums text-ink-body">{tot}</span>}
              <span className={cn('flex w-full max-w-[44px] flex-col gap-[2px] transition-opacity', hover != null && hover !== i && 'opacity-50')}>
                {order.map(([key, n, c]) => <React.Fragment key={key}>{seg(n, c, key === topKey)}</React.Fragment>)}
              </span>
              {hover === i && (
                <span className="pointer-events-none absolute bottom-full z-10 mb-1 whitespace-nowrap rounded-md border border-line-subtle bg-surface px-2.5 py-1.5 text-[12px] text-ink-body shadow-menu">
                  <b className="block text-ink-strong">{d.full}</b>
                  {d.ok} {labels[0].toLowerCase()} · {d.bad} {labels[1].toLowerCase()}{d.other ? ` · ${d.other} ${labels[2].toLowerCase()}` : ''}
                </span>
              )}
            </div>
          );
        })}
      </div>
      <div className="flex gap-3">
        {days.map((d, i) => (
          <span key={d.full} className={cn('flex-1 text-center text-[11.5px]', i === days.length - 1 ? 'font-semibold text-ink-strong' : 'text-ink-muted')}>{d.label}</span>
        ))}
      </div>
    </div>
  );
}

export function LiveTenantDashboard({ name, desc, tenantId }: { name: string; desc: string; tenantId: string }) {
  const base = useBase();
  const openPalette = useOpenPalette();
  const to = (p: string) => `${base}/${p}`;
  const opt = { staleTime: 30_000, retry: false } as const;
  const agents = useQuery({ queryKey: ['pg-agents', tenantId], queryFn: () => fetchAgents(tenantId), ...opt });
  const jobs = useQuery({ queryKey: ['dash-jobs', tenantId], queryFn: () => fetchJobs(tenantId, 200), ...opt });
  const wf = useQuery({ queryKey: ['dash-wf', tenantId], queryFn: () => listWfRuns(tenantId, { limit: 100 }), ...opt });
  const ev = useQuery({ queryKey: ['dash-ev', tenantId], queryFn: () => listEvalRuns(tenantId, { limit: 20 }), ...opt });

  const now = Date.now();
  const all = jobs.data?.items ?? [];
  const week = all.filter((j) => now - Date.parse(j.created_at) < 7 * DAY);
  const ok = week.filter((j) => j.status === 'succeeded');
  const failed = week.filter((j) => j.status === 'failed');
  const done = ok.length + failed.length;
  const times = ok.filter((j) => j.running_at && j.finished_at).map((j) => Date.parse(j.finished_at!) - Date.parse(j.running_at!));
  const waiting = (wf.data?.items ?? []).filter((r) => r.status === 'waiting');
  const evals = (ev.data?.items ?? []).filter((r) => r.status === 'succeeded' || r.status === 'failed');
  const nAgents = agents.data?.items.length ?? 0;
  const n = (q: { isLoading: boolean; isError: boolean }, v: string) => (q.isLoading ? '…' : q.isError ? '—' : v);

  // questions per day, oldest first
  const days = countByDay(week, (j) => Date.parse(j.created_at), (j) => (j.status === 'succeeded' ? 'ok' : j.status === 'failed' ? 'bad' : 'other'), 7, now);

  // the busiest agents this week
  const byAgent = new Map<string, PlatformJob[]>();
  for (const j of week) byAgent.set(j.agent_name ?? j.agent_id, [...(byAgent.get(j.agent_name ?? j.agent_id) ?? []), j]);
  const busiest = [...byAgent.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 5);
  const topN = Math.max(1, ...busiest.map(([, js]) => js.length));

  const steps: { t: string; p: string; done: boolean | null }[] = [
    { t: 'Connect a data source', p: 'sources', done: null },
    { t: 'Create a collection', p: 'collections?create=1', done: null },
    { t: 'Create an agent', p: 'agents?create=1', done: nAgents > 0 },
    { t: 'Ask it questions', p: 'playground', done: all.length > 0 },
    { t: 'Evaluate it', p: 'agents/evaluation', done: evals.length > 0 },
  ];
  const actions: [string, LucideIcon, string][] = [
    ['Ask a question', FlaskConical, 'playground'],
    ['Create agent', Plus, 'agents?create=1'],
    ['Run evaluation', ClipboardCheck, 'agents/evaluation'],
    ['Monitoring', Activity, 'monitoring'],
  ];

  return (
    <div className="flex max-w-[1440px] flex-col gap-5 px-8 pb-12 pt-4">
      {/* hero */}
      <section className="card relative overflow-hidden p-6">
        <span aria-hidden className="absolute inset-y-0 left-0 w-1" style={{ background: 'var(--brand)' }} />
        <div className="flex flex-wrap items-center gap-4">
          <span className="grid h-12 w-12 flex-none place-items-center rounded-xl font-mono text-[15px] font-bold text-white shadow-sm" style={{ background: 'linear-gradient(135deg, var(--brand), color-mix(in srgb, var(--brand) 65%, #000))' }}>
            {name.slice(0, 2).toUpperCase()}
          </span>
          <div className="min-w-[240px] flex-1">
            <h1 className="h1">{name}</h1>
            {desc && <div className="mt-0.5 text-ink-muted">{desc}</div>}
          </div>
          <button type="button" onClick={openPalette} className="flex h-10 min-w-[220px] flex-[0_1_340px] items-center gap-2.5 rounded-lg border border-line bg-surface px-3 text-left text-[13px] text-ink-subtle hover:border-brand">
            <Search size={15} />
            <span className="flex-1 truncate">Go to a page, agent or job</span>
            <span className="rounded-[3px] border border-line px-1.5 py-px font-mono text-[11px]">Ctrl K</span>
          </button>
        </div>
        <div className="mt-5 flex flex-wrap gap-2">
          {actions.map(([l, I, p]) => (
            <Link key={l} to={to(p)} className="inline-flex h-9 items-center gap-2 rounded-lg border border-line bg-surface px-3.5 text-[13px] font-medium text-ink-strong transition-colors hover:border-brand hover:text-brand">
              <I size={15} className="text-brand" />
              {l}
            </Link>
          ))}
        </div>
      </section>

      {/* headline figures */}
      <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,210px),1fr))' }}>
        <Kpi to={to('agents')} icon={Bot} tone="var(--brand)" k="Agents" v={n(agents, String(nAgents))} d="In this tenant" />
        <Kpi to={to('monitoring')} icon={MessagesSquare} tone="var(--info)" k="Questions · 7 days" v={n(jobs, String(week.length))} d={failed.length ? `${failed.length} failed` : 'None failed'} alert={false} />
        <Kpi to={to('monitoring')} icon={CheckCircle2} tone="var(--success)" k="Answered" v={n(jobs, done ? `${Math.round((ok.length / done) * 100)}%` : '—')} d={`${ok.length} of ${done} finished`} />
        <Kpi to={to('monitoring')} icon={Timer} tone="var(--warning)" k="Answer time" v={n(jobs, fmtS(quant(times, 0.5)))} d={`Median · p95 ${fmtS(quant(times, 0.95))}`} />
        <Kpi to={to('workflows')} icon={UserCheck} tone={waiting.length ? 'var(--danger)' : 'var(--neutral-500)'} k="Waiting for a person" v={n(wf, String(waiting.length))} d="Workflow steps to review" alert={waiting.length > 0} />
      </div>

      {/* activity */}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,7fr)_minmax(0,4fr)]">
        <Panel title="Questions per day" to={to('monitoring')} link="Monitoring">
          {jobs.isLoading ? <Empty>Loading…</Empty> : <DayBars days={days} />}
        </Panel>
        <Panel title="Busiest agents" to={to('agents')} link="All agents">
          {!busiest.length ? (
            <Empty>No questions in the last 7 days.</Empty>
          ) : (
            <ul className="m-0 flex list-none flex-col gap-3 px-5 pb-5 pt-2">
              {busiest.map(([a, js]) => {
                const bad = js.filter((j) => j.status === 'failed').length;
                return (
                  <li key={a}>
                    <Link to={to(`agents/${encodeURIComponent(a)}`)} className="group flex flex-col gap-1.5">
                      <span className="flex items-baseline justify-between gap-2">
                        <span className="ellipsis font-mono text-[13px] font-semibold text-ink-strong group-hover:text-brand">{a}</span>
                        <span className="flex-none text-[12px] tabular-nums text-ink-muted">
                          {js.length}
                          {bad ? <span className="text-danger-fg"> · {bad} failed</span> : null}
                        </span>
                      </span>
                      <span className="h-2 overflow-hidden rounded-full bg-surface-sunken">
                        <span className="block h-full rounded-full" style={{ width: `${(js.length / topN) * 100}%`, background: 'var(--brand)' }} />
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
      </div>

      {/* what needs a look, quality, next steps */}
      <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,340px),1fr))' }}>
        <Panel title="Recent failures" to={to('monitoring')}>
          {jobs.isLoading ? (
            <Empty>Loading…</Empty>
          ) : !failed.length && !waiting.length ? (
            <div className="flex items-center gap-2.5 px-5 pb-6 pt-3 text-[13px] text-success-fg">
              <CheckCircle2 size={16} /> Nothing failed in the last 7 days.
            </div>
          ) : (
            <ul className="m-0 list-none p-0">
              {waiting.slice(0, 2).map((r) => (
                <li key={r.id}>
                  <Link to={to(`workflows/${encodeURIComponent(r.workflow_id)}/runs/${encodeURIComponent(r.id)}`)} className="flex items-start gap-3 border-t border-line-subtle px-5 py-3 hover:bg-surface-hover">
                    <Clock size={15} className="mt-0.5 flex-none text-warning-fg" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13px] font-semibold text-ink-strong">Waiting for a person</span>
                      <span className="ellipsis block text-[12px] text-ink-muted">{r.workflow_id}</span>
                    </span>
                  </Link>
                </li>
              ))}
              {failed.slice(0, 5).map((j) => (
                <li key={j.id}>
                  <Link to={to(`monitoring/runs/${j.id}`)} className="flex items-start gap-3 border-t border-line-subtle px-5 py-3 hover:bg-surface-hover">
                    <CircleX size={15} className="mt-0.5 flex-none text-danger-fg" />
                    <span className="min-w-0 flex-1">
                      <span className="ellipsis block text-[13px] text-ink-strong">{j.user_prompt || '(no question)'}</span>
                      <span className="ellipsis block text-[12px] text-ink-muted">
                        <span className="font-mono">{j.agent_name ?? j.agent_id}</span> · {friendlyError(j.error ?? 'Failed').split('\nDetails:')[0]}
                      </span>
                    </span>
                    <span className="flex-none text-[11.5px] text-ink-muted">{relTime(j.created_at, now)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Latest evaluations" to={to('agents/evaluation')}>
          {ev.isLoading ? (
            <Empty>Loading…</Empty>
          ) : !evals.length ? (
            <Empty>No evaluation yet. Create a test set and run it.</Empty>
          ) : (
            <ul className="m-0 list-none p-0">
              {evals.slice(0, 5).map((r) => (
                <li key={r.id}>
                  <Link to={to(`agents/evaluation/runs/${encodeURIComponent(r.id)}`)} className="flex items-center gap-3 border-t border-line-subtle px-5 py-2.5 hover:bg-surface-hover">
                    <Ring v={r.summary?.pass_rate ?? null} size={38} stroke={4} />
                    <span className="min-w-0 flex-1">
                      <span className="ellipsis block text-[13px] font-semibold text-ink-strong">{r.agent_name ?? r.workflow_id ?? 'Run'}</span>
                      <span className="ellipsis block text-[12px] text-ink-muted">
                        {r.set_name}
                        {r.regressed ? <span className="text-danger-fg"> · regressed</span> : null}
                      </span>
                    </span>
                    <span className="flex-none text-[11.5px] text-ink-muted">{relTime(r.created_at, now)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Build an assistant">
          <ol className="m-0 list-none px-5 pb-4 pt-1">
            {steps.map((s, i) => (
              <li key={s.t} className="relative">
                {i < steps.length - 1 && <span aria-hidden className={cn('absolute left-[11px] top-8 h-[calc(100%-20px)] w-px', s.done ? 'bg-success' : 'bg-line')} />}
                <Link to={to(s.p)} className="group flex items-center gap-3 py-2">
                  <span className={cn('relative z-[1] grid h-6 w-6 flex-none place-items-center rounded-full text-[11.5px] font-semibold', s.done ? 'bg-success text-white' : 'bg-brand-tint text-brand')}>
                    {s.done ? <CheckCircle2 size={14} /> : i + 1}
                  </span>
                  <span className={cn('flex-1 text-[13.5px] group-hover:text-brand', s.done ? 'text-ink-muted' : 'font-medium text-ink-strong')}>{s.t}</span>
                  <ArrowRight size={14} className="text-ink-subtle opacity-0 transition-opacity group-hover:opacity-100" />
                </Link>
              </li>
            ))}
          </ol>
        </Panel>
      </div>
    </div>
  );
}
