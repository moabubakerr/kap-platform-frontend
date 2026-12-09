import * as React from 'react';
import { useCrumbs } from '@/app/shell/crumbs';
import { ScreenView } from '@/engine/ScreenView';
import { evidenceLiveScreen, evidenceScreen, type ListFilters } from './build';
import { useConfidence } from './useConfidence';
import { useRunsLive } from './useRunsLive';

/** AI Confidence Hub · Answer Evidence (route /evidence): every answer with its figures found, sources, detected problems and assessment.
 * Live tenant: the platform's finished runs; sample tenants: the prototype's answers. */
export default function EvidencePage() {
  const { ctx, tn } = useConfidence();
  const { tid, L } = useRunsLive(ctx);
  const [f, setF] = React.useState<ListFilters>({});
  useCrumbs([]);
  if (!ctx) return <ScreenView model={{ head: { title: 'Answer Evidence' }, sections: [{ empty: `No answer evidence records in ${tn}. The system tenant holds no business data or workloads.`, cols: [], rows: [] }] }} />;
  return <ScreenView model={tid ? evidenceLiveScreen(ctx, L, f, setF) : evidenceScreen(ctx, f, setF)} />;
}
