import { WF_FEATURE_MISSING } from '@/api/platformWf';
import { friendlyError } from '@/lib/friendlyError';
import type { WfHub } from './useWorkflows';

/** Above the workflow pages on the live tenant: a banner only for problems, else a small "Live · Refresh" line. */
export function WfLiveBanner({ c }: { c: WfHub }) {
  const L = c.live;
  if (!L) return null;
  if (L.missing || L.error)
    return (
      <div className="max-w-[1440px] px-8 pt-3">
        <div role="alert" className={`flex items-center gap-3 whitespace-pre-line rounded-sm px-3 py-2 text-[13px] ${L.missing ? 'bg-warning-bg text-warning-fg' : 'bg-danger-bg text-danger-fg'}`}>
          <span className="flex-1">{L.missing ? WF_FEATURE_MISSING : `Could not load workflows. ${friendlyError(L.error ?? '')}`}</span>
          <button type="button" className="font-medium underline" onClick={() => void L.reload()}>
            Try again
          </button>
        </div>
      </div>
    );
  return (
    <div className="flex max-w-[1440px] items-center justify-end gap-2 px-8 pt-2 text-[12px] text-ink-muted">
      <span className="inline-flex items-center gap-1.5">
        <span className={`h-1.5 w-1.5 rounded-full ${L.loading ? 'bg-warning' : 'bg-success'}`} />
        {L.loading ? 'Loading workflows…' : 'Live data'}
      </span>
      <button type="button" className="rounded px-1 font-medium text-brand hover:bg-brand-tint" onClick={() => void L.reload()}>
        Refresh
      </button>
    </div>
  );
}
