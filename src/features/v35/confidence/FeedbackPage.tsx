import * as React from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { listWfFeedback } from '@/api/platformWf';
import { useBase } from '@/app/shell/AppShell';
import { useCrumbs } from '@/app/shell/crumbs';
import { ScreenView } from '@/engine/ScreenView';
import { liveTenantId } from '@/v35/live';
import { feedbackLiveScreen, feedbackScreen, type ListFilters } from './build';
import { useConfidence } from './useConfidence';

/** AI Confidence Hub · Feedback (route /feedback). Live tenant: every rating the applications' users gave a workflow
 * answer, from the platform API; Open run goes to the run. Sample tenants: the prototype's negative feedback. */
export default function FeedbackPage() {
  const { ctx, tn } = useConfidence();
  const [f, setF] = React.useState<ListFilters>({});
  const base = useBase();
  const nav = useNavigate();
  useCrumbs([]);
  const tid = ctx ? liveTenantId(ctx.t) : null;
  const q = useQuery({ queryKey: ['wf-feedback', tid], queryFn: () => listWfFeedback(tid!), enabled: !!tid, refetchInterval: 15_000 });
  if (!ctx) return <ScreenView model={{ head: { title: 'Feedback' }, sections: [{ empty: `No feedback in ${tn}. The system tenant holds no business data or workloads.`, cols: [], rows: [] }] }} />;
  if (tid) {
    const L = {
      items: q.data?.items,
      loading: q.isLoading,
      error: q.error ? (q.error instanceof Error ? q.error.message : String(q.error)) : null,
      now: Date.now(),
      openRun: (wf: string, run: string) => nav(`${base}/workflows/${encodeURIComponent(wf)}/runs/${encodeURIComponent(run)}`),
    };
    return <ScreenView model={feedbackLiveScreen(ctx, L, f, setF)} />;
  }
  return <ScreenView model={feedbackScreen(ctx, f, setF)} />;
}
