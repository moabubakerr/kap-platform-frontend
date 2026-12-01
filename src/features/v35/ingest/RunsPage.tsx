import * as React from 'react';
import { CheckCircle2, CircleDashed, ListChecks, XCircle } from 'lucide-react';
import { useCrumbs } from '@/app/shell/crumbs';
import { act } from '@/engine/build';
import { ScreenView } from '@/engine/ScreenView';
import type { Run } from '@/v35/data/ingest';
import { countByDay, DayBars } from '@/features/v35/platform/LiveDashboard';
import { pgOfRun } from './pgView';
import { LiveBanner } from '@/v35/live';
import { canCancel, runsScreen, srcOfRun, type ListFilters } from './build';
import { kapOfRun } from './fromKap';
import { liveIngestStore } from './liveIngest';
import { liveRunsSection } from './LiveRunView';
import { isConsoleRun } from './consoleRuns';
import { isEmptyScan } from './runView';
import { PgBanner } from './PgSourceView';
import { useIngest } from './useIngest';

/** Data Ingestion Hub · Ingestion Runs (route /runs). Live tenant: status icons and progress per run. */
export default function RunsPage() {
  const c = useIngest();
  const [f, setF] = React.useState<ListFilters>({});
  /** KAP registers a run for every scan; scans that found nothing are hidden unless asked for */
  const [showEmpty, setShowEmpty] = React.useState(false);
  const raw = liveIngestStore.use();
  const K = c.tenant ? raw[c.tenant] : undefined;
  useCrumbs([]);
  const live = c.live && K;
  const emptyIds = new Set(live ? K!.jobs.filter((j) => isEmptyScan(j, isConsoleRun(j.id))).map((j) => j.id.slice(0, 8)) : []);
  const model = runsScreen(
    c,
    f,
    setF,
    live
      ? (runs) => {
          const shown = c.H.runs.filter((r) => !!kapOfRun(r)).length;
          const reported = Object.values(K!.jobTotals ?? {}).reduce((a, b) => a + b, 0);
          const errs = Object.entries(K!.jobErrors ?? {});
          const pgTotal = c.pg.state?.exportsTotal ?? 0;
          const pgShown = c.pg.state?.exports.length ?? 0;
          const notes = [
            pgTotal > pgShown ? `The platform reports ${pgTotal.toLocaleString('en-US')} Postgres exports; the newest ${pgShown.toLocaleString('en-US')} are shown.` : '',
            reported > shown ? `KAP reports ${reported.toLocaleString('en-US')} runs; the newest ${shown.toLocaleString('en-US')} are shown.` : '',
            ...errs.map(([p, e]) => `Could not read the runs of ${p} from KAP (${e}); the runs shown for it may be out of date.`),
          ].filter(Boolean);
          return {
            ...liveRunsSection({
              runs: showEmpty ? runs : runs.filter((r) => !emptyIds.has(r.id)),
              srcOf: (r) => srcOfRun(c.H, r),
              go: c.go,
              canCancel: (r) => canCancel(c, r),
              cancel: (r) => c.a.cancelRun?.(r),
              empty: c.H.runs.length ? 'No runs match the filters.' : 'No ingestion runs yet. Process a collection, or wait for a data source scan.',
            }),
            title: 'Runs',
            badge: String(showEmpty ? runs.length : runs.filter((r) => !emptyIds.has(r.id)).length),
            sacts: emptyIds.size ? [act(showEmpty ? 'Hide empty scans' : `Show empty scans (${emptyIds.size.toLocaleString('en-US')})`, () => setShowEmpty(!showEmpty), 'ghost')] : [],
            callout: notes.length ? notes.join(' ') : undefined,
          };
        }
      : undefined,
  );
  // live: figures and runs per day above the list (scans that found nothing are not counted)
  const real = c.H.runs.filter((r) => !emptyIds.has(r.id));
  const at = (r: Run) => {
    const t = kapOfRun(r)?.createdAt ?? pgOfRun(r)?.createdAt;
    return t ? Date.parse(t) : null;
  };
  const state = (r: Run) => (r.st === 'Succeeded' ? 'ok' : r.st === 'Failed' || r.st === 'Partially succeeded' ? 'bad' : 'other') as 'ok' | 'bad' | 'other';
  const week = real.filter((r) => (at(r) ?? 0) > Date.now() - 7 * 86_400_000);
  const fin = week.filter((r) => state(r) !== 'other');
  const running = c.H.runs.filter((r) => r.st === 'Running' || r.st === 'Queued').length;
  const failed = week.filter((r) => state(r) === 'bad').length;
  const shown = live
    ? {
        ...model,
        head: {
          ...model.head,
          icon: ListChecks,
          stats: [
            { k: 'Runs · 7 days', v: week.length.toLocaleString('en-US'), c: 'var(--brand)', icon: ListChecks },
            { k: 'Succeeded', v: fin.length ? `${Math.round((fin.filter((r) => state(r) === 'ok').length / fin.length) * 100)}%` : '—', c: 'var(--success)', icon: CheckCircle2 },
            { k: 'Running now', v: String(running), c: running ? 'var(--info)' : 'var(--neutral-500)', icon: CircleDashed },
            { k: 'Failed · 7 days', v: String(failed), c: failed ? 'var(--danger)' : 'var(--neutral-500)', icon: XCircle },
          ],
        },
        sections: [
          { title: 'Runs per day', custom: <div className="card pt-4"><DayBars days={countByDay(real, at, state, 14)} labels={['Succeeded', 'Failed', 'Running or cancelled']} /></div> },
          ...model.sections,
        ],
      }
    : model;
  return (
    <>
      <LiveBanner live={c.liveState} what="ingestion runs (KAP pipeline jobs)" />
      <PgBanner pg={c.pg} quiet />
      <ScreenView model={shown} />
    </>
  );
}
