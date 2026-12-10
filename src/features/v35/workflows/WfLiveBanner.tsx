import { WF_FEATURE_MISSING } from '@/api/platformWf';
import { friendlyError } from '@/lib/friendlyError';
import type { WfHub } from './useWorkflows';

/** Above the workflow pages on the live tenant: a banner only for problems (the "Live data · Refresh" line was removed on 10 Dec 2026). */
export function WfLiveBanner({ c }: { c: WfHub }) {
  const L = c.live;
  if (!L || !(L.missing || L.error)) return null;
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
}
