import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { listWfRuns } from '@/api/platformWf';
import { useBase } from '@/app/shell/AppShell';
import { liveTenantId } from '@/v35/live';
import type { ConfCtx, RunsLive } from './build';

/** The newest runs of a live tenant for the Confidence Hub (null for a sample tenant). Refreshed every 15 s. */
export function useRunsLive(ctx: ConfCtx | null): { tid: string | null; L: RunsLive } {
  const base = useBase();
  const nav = useNavigate();
  const tid = ctx ? liveTenantId(ctx.t) : null;
  const q = useQuery({ queryKey: ['wf-runs-confidence', tid], queryFn: () => listWfRuns(tid!, { limit: 200 }), enabled: !!tid, refetchInterval: 15_000 });
  return {
    tid,
    L: {
      runs: q.data?.items,
      loading: q.isLoading,
      error: q.error ? (q.error instanceof Error ? q.error.message : String(q.error)) : null,
      now: Date.now(),
      openRun: (wf, run) => nav(`${base}/workflows/${encodeURIComponent(wf)}/runs/${encodeURIComponent(run)}`),
    },
  };
}
