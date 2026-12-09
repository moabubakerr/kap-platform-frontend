import { useCrumbs } from '@/app/shell/crumbs';
import { ScreenView } from '@/engine/ScreenView';
import { confovLiveScreen, confovScreen } from './build';
import { useConfidence } from './useConfidence';
import { useRunsLive } from './useRunsLive';

/** AI Confidence Hub · Overview (route /confidence): grounding, sources, flagged answers, evidence quality, feedback trend.
 * Live tenant: from the platform's runs (each measured in code when it ended); sample tenants: the prototype's data. */
export default function ConfidencePage() {
  const { ctx, tn } = useConfidence();
  const { tid, L } = useRunsLive(ctx);
  useCrumbs([]);
  if (!ctx) return <ScreenView model={{ head: { title: 'AI Confidence Hub' }, sections: [{ empty: `No answers in ${tn}. The system tenant holds no business data or workloads.`, cols: [], rows: [] }] }} />;
  return <ScreenView model={tid ? confovLiveScreen(ctx, L) : confovScreen(ctx)} />;
}
