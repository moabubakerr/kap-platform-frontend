/**
 * Agent instructions (route /agents/:agentId/instructions): the system prompt
 * builder on its own page, with room for the blocks. Saving PATCHes KAP and
 * records a new prompt version in the platform (shared by every user).
 */
import * as React from 'react';
import { ArrowLeft, Search } from 'lucide-react';
import { useCrumbs } from '@/app/shell/crumbs';
import { Page } from '@/components/common/layout';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { friendlyError } from '@/lib/friendlyError';
import { kapOf } from './fromKap';
import { insertSearch } from './liveForms';
import { PromptBuilder } from './PromptBuilder';
import { versionsOf } from './promptBlocks';
import { syncPromptVersions } from './promptSync';
import { BLOCK_START, needsSearch } from './searchBlock';
import { useAgents } from './useAgents';

export default function InstructionsPage({ agentId }: { agentId: string }) {
  const c = useAgents();
  const ag = c.D.agents.find((a) => a.id === agentId);
  const K = kapOf(ag)?.agent;
  const T = c.tenant ?? '';
  useCrumbs([agentId, 'Instructions']);

  const [v, setV] = React.useState<Record<string, any>>(() => {
    const latest = K ? versionsOf(T, K.name)[0] : undefined;
    return latest ? { prompt: latest.text, promptBlocks: structuredClone(latest.blocks) } : { prompt: '' };
  });
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState('');
  const [sync, setSync] = React.useState<'loading' | 'ok' | 'offline'>('loading');
  const set = React.useCallback((k: string, val: unknown) => {
    setErr('');
    setV((s) => ({ ...s, [k]: val }));
  }, []);

  // the shared version history lives in the platform (KAP never returns a prompt)
  const tid = c.liveState.tenantId;
  const name = K?.name;
  React.useEffect(() => {
    if (!tid || !name) return;
    let gone = false;
    void syncPromptVersions(tid, T, name).then((okay) => {
      if (gone) return;
      setSync(okay ? 'ok' : 'offline');
      const latest = versionsOf(T, name)[0];
      // open the latest version unless the editor already has text
      if (latest) setV((s) => (String(s.prompt ?? '').trim() ? s : { ...s, prompt: latest.text, promptBlocks: structuredClone(latest.blocks) }));
    });
    return () => {
      gone = true;
    };
  }, [tid, T, name]);
  const back = () => c.go.agent(agentId, 'config');

  if (!ag || !K || !c.live) {
    return (
      <Page>
        <div className="py-10 text-[14px] text-ink-muted">{c.liveState.loading ? 'Loading the agent…' : 'This agent is not a KAP agent of this tenant, or it was not found.'}</div>
        <Button variant="outline" size="sm" onClick={back}>
          <ArrowLeft size={14} /> Back to the agent
        </Button>
      </Page>
    );
  }

  const info = c.live.opts.search ?? {};
  const search = needsSearch(K.allowed_tools || [], K.collections || [], info);
  const choice = c.live.choice(K.id);
  const save = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const e = await c.live!.a.savePrompt(ag, v);
      if (e) setErr(e);
      else back();
    } catch (x) {
      setErr(x instanceof Error ? x.message : String(x));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Page wide>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <button type="button" onClick={back} aria-label="Back to the agent" className="rounded-md p-1.5 text-ink-muted hover:bg-surface-hover hover:text-ink-strong">
          <ArrowLeft size={18} />
        </button>
        <div className="min-w-0">
          <h1 className="text-[20px] font-semibold leading-tight text-ink-strong">Instructions</h1>
          <div className="text-[12.5px] text-ink-muted">
            <span className="font-mono">{K.name}</span> · the system prompt KAP sends to the model with every job
          </div>
        </div>
        <div className="ml-auto flex items-center gap-2">
          {search && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              title={`Replaces the search instructions block ("${BLOCK_START}"), or adds it at the end.`}
              onClick={() => insertSearch(v, set, K.description || '', K.collections || [], info, choice)}
            >
              <Search size={14} /> Insert search instructions
            </Button>
          )}
          <Button type="button" size="sm" variant="quiet" onClick={back}>
            Cancel
          </Button>
          <Button type="button" size="sm" disabled={busy || !String(v.prompt ?? '').trim()} onClick={() => void save()}>
            {busy ? 'Saving…' : 'Save to KAP'}
          </Button>
        </div>
      </div>
      {sync === 'loading' && <div className="mb-3 text-[12.5px] text-ink-muted">Loading the saved versions…</div>}
      {sync === 'offline' && (
        <div className="mb-3 rounded-sm bg-warning-bg px-3 py-2 text-[13px] text-warning-fg">The platform API could not be reached: showing the versions saved in this browser only.</div>
      )}
      {err && <div role="alert" className={cn('mb-3 whitespace-pre-line rounded-sm bg-danger-bg px-3 py-2.5 text-[13px] text-danger-fg')}>{friendlyError(err)}</div>}
      <PromptBuilder k="prompt" v={v} set={set} tenant={T} agent={K.name} tall />
    </Page>
  );
}
