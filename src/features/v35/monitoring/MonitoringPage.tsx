import * as React from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Activity, CheckCircle2, CircleDashed, MessagesSquare, Timer, XCircle } from 'lucide-react';
import { useBase, useScope } from '@/app/shell/AppShell';
import { useCrumbs } from '@/app/shell/crumbs';
import { useJobs } from '@/api/core';
import { ScreenView } from '@/engine/ScreenView';
import type { Job } from '@/types';
import { countByDay, DayBars } from '@/features/v35/platform/LiveDashboard';
import { AgentLoad, FailureReasons, JobFeed } from './MonitoringParts';
import { EmptyState, Skeleton } from '@/components/common/primitives';
import { Button } from '@/components/ui/button';
import { Page } from '@/components/common/layout';
import type { ScreenModel } from '@/engine/types';
import { JOB_FILTERS_DEFAULT, jobsScreen, MONITOR_TABS, tracesScreen, type JobFilters } from './build';

/** Monitoring & Insights: Jobs · Traces · Sessions · Knowledge Gaps (route /monitoring/:tab?). */
export default function MonitoringPage() {
  const { tab = 'jobs' } = useParams();
  const base = useBase();
  const scope = useScope();
  const nav = useNavigate();
  const live = scope.kind === 'project' && !!scope.project.live;
  const { data: jobs, isLoading, isError, refetch } = useJobs();
  const [f, setF] = React.useState<JobFilters>(JOB_FILTERS_DEFAULT);
  const current = MONITOR_TABS.find((t) => t.value === tab)?.value ?? 'jobs';
  useCrumbs([MONITOR_TABS.find((t) => t.value === current)?.label]);

  const head = {
    title: 'Monitoring & Insights',
    // live: only what the platform reports (sessions and knowledge gaps are not ported yet)
    tabs: live ? MONITOR_TABS.filter((t) => t.value === 'jobs' || t.value === 'traces') : MONITOR_TABS,
    tab: current,
    setTab: (v: string) => nav(v === 'jobs' ? `${base}/monitoring` : `${base}/monitoring/${v}`),
  };
  const ctx = {
    head,
    live,
    openRun: (id: string, t?: string) => {
      const j = jobs?.find((x) => x.id === id);
      // a question answered on the platform without a KAP job: its page is the workflow run
      if (j?.runId && j.workflowId) nav(`${base}/workflows/${j.workflowId}/runs/${j.runId}`);
      else nav(`${base}/monitoring/runs/${id}${t ? `/${t}` : ''}`);
    },
    openAgent: (a: string) => nav(`${base}/agents/${a}`),
  };

  if (isLoading) {
    return (
      <Page>
        <Skeleton className="h-8 w-80" />
        <Skeleton className="h-20" />
        <Skeleton className="h-[420px]" />
      </Page>
    );
  }
  if (isError) {
    return (
      <Page>
        <EmptyState
          icon={<Activity size={22} />}
          title="Cannot reach the platform API"
          body="Executions could not be loaded. The platform service may be down: try again in a moment, or contact the platform team."
          actions={<Button onClick={() => void refetch()}>Try again</Button>}
        />
      </Page>
    );
  }

  let model: ScreenModel;
  if (live && (current === 'jobs' || current === 'traces')) model = liveModel(jobs ?? [], f, setF, ctx, current === 'traces');
  else if (current === 'traces') model = tracesScreen(jobs ?? [], f, setF, ctx);
  else if (current === 'jobs') model = jobsScreen(jobs ?? [], f, setF, ctx);
  else
    model = {
      head,
      sections: [
        current === 'sessions'
          ? { callout: 'Ask AI sessions are being ported to this view. The current conversation list is available meanwhile.', sacts: [{ l: 'Open conversations', f: () => nav(`${base}/conversations`), v: 'outline' }], title: 'Sessions' }
          : { callout: 'Knowledge gaps — questions the agents could not answer from the available data — are being ported to this view.', title: 'Knowledge gaps' },
      ],
    };
  if (live) model.head = { ...model.head, sub: 'Live · refreshes every 10 s' };
  return <ScreenView model={model} />;
}

const DAY = 86_400_000;

/**
 * Live Jobs and Traces: figures, questions per day, load per agent, the most
 * common failure reasons, then the questions themselves (filtered).
 */
function liveModel(jobs: Job[], f: JobFilters, setF: (f: JobFilters) => void, c: { head: ScreenModel['head']; openRun: (id: string, t?: string) => void; openAgent: (a: string) => void }, traces: boolean): ScreenModel {
  const base = traces ? tracesScreen(jobs, f, setF, { ...c, live: true }) : jobsScreen(jobs, f, setF, { ...c, live: true });
  const keep = new Set((base.sections.find((s) => s.rows)?.rows ?? []).map((r) => r.key.replace(/^(j|tr):/, '')));
  const shown = jobs.filter((j) => keep.has(j.id)).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  const now = Date.now();
  const week = jobs.filter((j) => now - Date.parse(j.createdAt) < 7 * DAY);
  const ok = week.filter((j) => j.status === 'succeeded');
  const fin = week.filter((j) => j.status === 'succeeded' || j.status === 'failed');
  const failed = week.filter((j) => j.status === 'failed').length;
  const running = jobs.filter((j) => j.status === 'running' || j.status === 'queued').length;
  const times = ok.map((j) => j.durationS).sort((a, b) => a - b);
  const med = times.length ? times[Math.floor(times.length / 2)] : null;
  const p95 = times.length ? times[Math.min(times.length - 1, Math.floor(0.95 * times.length))] : null;
  const fmtS = (s: number | null) => (s == null ? '—' : s < 60 ? `${s.toFixed(1)} s` : `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`);
  const state = (j: Job) => (j.status === 'succeeded' ? 'ok' : j.status === 'failed' ? 'bad' : 'other') as 'ok' | 'bad' | 'other';
  return {
    head: {
      ...base.head,
      icon: Activity,
      stats: [
        { k: 'Questions · 7 days', v: String(week.length), c: 'var(--brand)', icon: MessagesSquare },
        { k: 'Answered', v: fin.length ? `${Math.round((ok.length / fin.length) * 100)}%` : '—', c: 'var(--success)', icon: CheckCircle2, sub: `${ok.length} of ${fin.length} finished` },
        { k: 'Failed · 7 days', v: String(failed), c: failed ? 'var(--danger)' : 'var(--neutral-500)', icon: XCircle },
        { k: 'Answer time', v: fmtS(med), c: 'var(--warning)', icon: Timer, sub: `Median · p95 ${fmtS(p95)}` },
        { k: 'Running now', v: String(running), c: running ? 'var(--info)' : 'var(--neutral-500)', icon: CircleDashed },
      ],
    },
    filters: base.filters,
    sections: [
      ...(traces
        ? []
        : [
            {
              custom: (
                <div className="grid gap-4 lg:grid-cols-[minmax(0,7fr)_minmax(0,4fr)]">
                  <section className="card flex flex-col pt-4">
                    <h3 className="m-0 px-5 pb-2 text-[15px] font-semibold text-ink-strong">Questions per day</h3>
                    <DayBars days={countByDay(jobs, (j) => Date.parse(j.createdAt), state, 14)} />
                  </section>
                  <section className="card flex flex-col pt-4">
                    <h3 className="m-0 px-5 pb-2 text-[15px] font-semibold text-ink-strong">By agent · 7 days</h3>
                    <AgentLoad jobs={week} open={c.openAgent} />
                  </section>
                </div>
              ),
            },
            {
              custom: (
                <section className="card flex flex-col pt-4">
                  <h3 className="m-0 px-5 pb-2 text-[15px] font-semibold text-ink-strong">Why questions failed · 7 days</h3>
                  <FailureReasons jobs={week} open={(id) => c.openRun(id)} />
                </section>
              ),
            },
          ]),
      {
        title: traces ? 'Traced questions' : 'Questions',
        badge: String(shown.length),
        custom: (
          <JobFeed
            jobs={shown}
            traces={traces}
            open={(id) => c.openRun(id, traces ? 'trace' : undefined)}
            empty={traces ? 'No traced questions yet. A question is traced once its model calls go through the platform gateway.' : f.q || f.status !== 'Any status' ? 'No questions match.' : 'No questions yet. Ask one in the Playground.'}
          />
        ),
      },
    ],
  };
}
