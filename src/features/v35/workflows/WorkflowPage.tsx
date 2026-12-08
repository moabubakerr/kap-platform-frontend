import * as React from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { useCrumbs } from '@/app/shell/crumbs';
import { ScreenView } from '@/engine/ScreenView';
import { useAgents } from '@/features/v35/agents/useAgents';
import { workflowEvalSections } from '@/features/v35/evals/evalBuild';
import { useEvals } from '@/features/v35/evals/useEvals';
import { WF_TABS, wfTabOf, workflowScreen } from './build';
import { Designer } from './Designer';
import { draftOf } from './logic';
import { useWorkflows } from './useWorkflows';
import { WfLiveBanner } from './WfLiveBanner';
import { WfTryPanel } from './WfTryPanel';
import { useAddToTestSet } from '@/features/v35/evals/addToSet';

/** Workflow details (route /workflows/:workflowId/:tab?): Overview · Designer · Evaluation · Versions · Metrics.
 * Live tenant: the Evaluation tab shows the platform's evaluations of this workflow and the draft's publish gate. */
export default function WorkflowPage() {
  const { workflowId = '', tab } = useParams();
  const [params] = useSearchParams();
  const c = useWorkflows();
  // ?run=<id>[&v=<version>] (from a run page's "Show in run history"): open the designer's Run history on that
  // run once the workflow is known; replay() navigates to the plain address, so this runs once
  const runQ = params.get('run');
  const vQ = params.get('v') ?? '';
  const wQ = c.D.workflows.find((x) => x.id === workflowId);
  React.useEffect(() => {
    if (runQ && wQ) c.a.replay(wQ, runQ, vQ);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runQ, vQ, wQ?.id]);
  const e = useEvals(useAgents());
  const addCase = useAddToTestSet(c.tid);
  let model = workflowScreen(c, workflowId, tab, (v) => c.go.wf(workflowId, v), (w, vsel) => <Designer hub={c} w={w} vsel={vsel} />);
  const w = c.D.workflows.find((x) => x.id === workflowId);
  if (c.liveRuns && w && model.head.tab === 'eval') {
    const dv = draftOf(w);
    // ask one question (playground), then the test sets and their runs
    const tryIt = c.tid
      ? [{ custom: <WfTryPanel w={w} tid={c.tid} who={c.actor} canRun={c.canExec} openRun={(id) => c.go.wf(w.id, 'runs/' + encodeURIComponent(id))} addCase={(q, a) => void addCase({ question: q, answer: a, source: 'workflow' })} /> }]
      : [];
    model = { ...model, sections: [...tryIt, ...workflowEvalSections(e, w.id, dv && dv.cfg ? { v: dv.v, cfg: dv.cfg } : null)] };
  }
  useCrumbs([w ? w.n : workflowId, WF_TABS.find((x) => x.value === wfTabOf(tab))?.label]);
  return (
    <>
      <WfLiveBanner c={c} />
      <ScreenView model={model} />
    </>
  );
}
