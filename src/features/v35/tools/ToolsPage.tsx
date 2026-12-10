import * as React from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { listPlatformTools, type PlatformTool } from '@/api/platformWf';
import { useCrumbs } from '@/app/shell/crumbs';
import { useDialogs } from '@/engine/dialogs';
import { ScreenView } from '@/engine/ScreenView';
import { LiveBanner } from '@/v35/live';
import { emptyTenant, modHead, platformStepDetails, toolsScreen, TOOLS_TABS, type ListFilters } from './build';
import { useToolsCtx } from './useTools';

/** AI Agent Tools · Tools (route /tools?open=tl:<server>:<tool>): one inventory of every tool available to the tenant;
 * on a live tenant the steps the platform runs itself are in the same table (source "Platform"). */
export default function ToolsPage() {
  const c = useToolsCtx();
  const d = useDialogs();
  const [sp] = useSearchParams();
  const [f, setF] = React.useState<ListFilters>({});
  useCrumbs(['Tools']);
  const tid = c.live.on ? c.live.tenantId : null;
  const steps = useQuery({ queryKey: ['platform-tools', tid], queryFn: () => listPlatformTools(tid!), enabled: !!tid, staleTime: 60_000 });
  if (!c.ok) {
    const head = modHead('AI Agent Tools', TOOLS_TABS, 'tools', (v) => c.nav(v === 'mcpconn' ? `${c.base}/tools/mcp` : `${c.base}/tools`));
    return <ScreenView model={emptyTenant(head, 'tools', c.tn, c.key === 'default')} />;
  }
  const details = (t: PlatformTool) => d.info(t.label + ' · ' + (t.kind === 'AI' ? 'one model call' : 'deterministic code'), t.what + '\n\n' + t.how, platformStepDetails(t));
  const ps = tid ? { items: steps.data?.items, loading: steps.isLoading, details, openWorkflow: (id: string) => c.go.workflow(id) } : undefined;
  const model = toolsScreen(c, f, setF, sp.get('open') ?? undefined, ps);
  return (
    <>
      <LiveBanner live={c.live} what="tools and agents' allowed tools" />
      <ScreenView model={model} />
    </>
  );
}
