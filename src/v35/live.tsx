/**
 * Live hubs: for a tenant marked `live` (sandbox), a hub's session store is
 * filled from KAP instead of the design's sample data, and its actions write to
 * KAP. The builders and pages stay the same; only the data source changes.
 *
 *   const live = useLiveLoad('agents', tenantKey, async (tenantId) => {
 *     const agents = await kapAll<KapAgent>(tenantId, 'agents');
 *     agentFactoryStore.update((d) => { d.sandbox.agents = agents.map(toAgent); });
 *   });
 *   // in an action:  if (live.on) return liveSave(live, () => kap(id, 'PATCH', `agents/${a}`, body));
 *   <LiveBanner live={live} what="agents" />
 *
 * Other tenants keep the design's sample data.
 */
import * as React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { PROJECTS } from '@/mocks/projects';
import { kapError } from '@/api/kap';
import { friendlyError } from '@/lib/friendlyError';
import type { TenantKey } from './iam';

/** KAP tenant id when this tenant's hubs are live, else null. */
export function liveTenantId(tenantKey: TenantKey | string | null | undefined): string | null {
  const p = PROJECTS.find((x) => x.key === tenantKey);
  return p?.live ? p.tenantId : null;
}

export interface Live {
  /** this tenant is live */
  on: boolean;
  tenantId: string | null;
  loading: boolean;
  /** first-load or refresh error */
  error: string | null;
  /** refetch from KAP (after a write) */
  reload: () => Promise<void>;
  /** when the store was last filled */
  at: number | null;
}

/** Default refresh of live data while the page is visible. KAP changes on its own
 * (connector scans every few minutes, workers finishing), so screens must not
 * wait for a manual refresh. */
export const LIVE_DEFAULT_REFRESH_MS = 30_000;

/**
 * Fill a store from KAP for a live tenant. `load` writes into the store; it runs
 * on first use, on `reload()`, when the window regains focus, and every
 * `refreshMs` (default `LIVE_DEFAULT_REFRESH_MS`; `0` = no polling) while visible.
 * `key` names the dataset; hubs sharing a key share one load.
 */
export function useLiveLoad(key: string, tenantKey: TenantKey | string | null | undefined, load: (tenantId: string) => Promise<void>, refreshMs?: number): Live {
  const tenantId = liveTenantId(tenantKey);
  const qc = useQueryClient();
  const loadRef = React.useRef(load);
  loadRef.current = load;
  const q = useQuery({
    queryKey: ['live', key, tenantId],
    enabled: !!tenantId,
    queryFn: async () => {
      await loadRef.current(tenantId!);
      return Date.now();
    },
    staleTime: 10_000,
    refetchInterval: refreshMs === 0 ? false : (refreshMs ?? LIVE_DEFAULT_REFRESH_MS),
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    retry: 1,
  });
  const reload = React.useCallback(async () => {
    await qc.invalidateQueries({ queryKey: ['live', key, tenantId] });
  }, [qc, key, tenantId]);
  return { on: !!tenantId, tenantId, loading: !!tenantId && q.isLoading, error: q.error ? kapError(q.error) : null, reload, at: q.data ?? null };
}

/** Run a KAP write for a dialog: '' on success (after reloading), else KAP's message. */
export async function liveSave(live: Pick<Live, 'reload'>, write: () => Promise<unknown>, after?: () => void): Promise<string> {
  try {
    await write();
  } catch (e) {
    return kapError(e);
  }
  after?.();
  await live.reload();
  return '';
}

/** Strip above a live hub: where the data comes from, loading and errors. */
/**
 * Strip above a live hub. Only problems get a full-width banner; while all is
 * well it is a small "Live · Refresh" line, so it does not push the page down.
 */
export function LiveBanner({ live, what }: { live: Live; what: string }) {
  if (!live.on) return null;
  if (live.error)
    return (
      <div role="alert" className="mb-3 flex items-center gap-3 whitespace-pre-line rounded-sm bg-danger-bg px-3 py-2 text-[13px] text-danger-fg">
        <span className="flex-1">{`Could not load ${what}. ${friendlyError(live.error)}`}</span>
        <button type="button" className="font-medium underline" onClick={() => void live.reload()}>
          Try again
        </button>
      </div>
    );
  return (
    <div className="-mb-1 flex items-center justify-end gap-2 text-[12px] text-ink-muted">
      <span className="inline-flex items-center gap-1.5">
        <span className={`h-1.5 w-1.5 rounded-full ${live.loading ? 'bg-warning' : 'bg-success'}`} />
        {live.loading ? `Loading ${what}…` : 'Live data'}
      </span>
      <button type="button" className="rounded px-1 font-medium text-brand hover:bg-brand-tint" onClick={() => void live.reload()}>
        Refresh
      </button>
    </div>
  );
}
