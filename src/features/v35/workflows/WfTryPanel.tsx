/**
 * "Try a question" for a workflow (live tenant): ask one question of a version
 * (draft or published) and watch the run step by step, without a test set.
 * Each question is a real test run: it appears in the workflow's runs.
 */
import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, Circle, CircleSlash, Loader2, Send, XCircle } from 'lucide-react';
import { getWfRun, startWfRun, type WfRunRec } from '@/api/platformWf';
import { Button } from '@/components/ui/button';
import { DsPill } from '@/engine/ScreenView';
import { friendlyError } from '@/lib/friendlyError';
import { cn } from '@/lib/utils';
import { stP } from './logic';
import type { Workflow } from './types';
import { isActiveWfRun, runSt } from './wfLive';

const STEP_ICON = { done: CheckCircle2, failed: XCircle, running: Loader2, waiting: Loader2, pending: Circle, skipped: CircleSlash } as const;

export function WfTryPanel({ w, tid, who, canRun, openRun, addCase }: { w: Workflow; tid: string; who: string; canRun: boolean; openRun: (id: string) => void; addCase?: (q: string, answer: string | null) => void }) {
  const versions = w.vers.filter((v) => v.st === 'Draft' || v.st === 'Published');
  const [ver, setVer] = React.useState(() => (versions.find((v) => v.st === 'Draft') ?? versions[0])?.v ?? '');
  const [q, setQ] = React.useState('');
  const [runId, setRunId] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState('');
  const run = useQuery({
    queryKey: ['wf-try', tid, runId],
    queryFn: () => getWfRun(tid, runId!),
    enabled: !!runId,
    refetchInterval: (query) => (isActiveWfRun(query.state.data as WfRunRec | undefined) ? 1500 : false),
  });
  const r = run.data;

  const send = async () => {
    const text = q.trim();
    if (!text || !ver) return;
    setBusy(true);
    setErr('');
    try {
      const started = await startWfRun(tid, { workflow_id: w.id, input: text, version: ver, trigger: 'test', created_by: who });
      setRunId(started.id);
    } catch (e) {
      setErr(friendlyError(e instanceof Error ? e.message : String(e)).split('\nDetails:')[0]);
    } finally {
      setBusy(false);
    }
  };

  const steps = (r?.steps ?? []).filter((s) => s.kind !== 'entry' && s.kind !== 'output' && s.seq != null).sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
  const active = isActiveWfRun(r);

  return (
    <div className="card flex flex-col gap-4 p-5">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <div className="text-[15px] font-semibold text-ink-strong">Try a question</div>
          <div className="text-[12.5px] text-ink-muted">Runs the whole workflow once and shows each step.</div>
        </div>
        <label className="flex items-center gap-2 text-[12.5px] text-ink-muted">
          Version
          <select value={ver} onChange={(e) => setVer(e.target.value)} className="h-9 rounded-md border border-line bg-surface px-2 text-[13px] font-medium text-ink-strong">
            {versions.map((v) => (
              <option key={v.v} value={v.v}>
                {v.v} · {v.st === 'Draft' ? 'draft' : 'published'}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className={cn('flex items-end gap-2 rounded-xl border bg-surface px-2 py-1.5', canRun ? 'border-line focus-within:border-brand focus-within:shadow-focus' : 'border-line bg-surface-sunken')}>
        <textarea
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              if (canRun && !busy) void send();
            }
          }}
          rows={1}
          disabled={!canRun}
          placeholder={canRun ? `Ask ${w.n} a question…` : 'Your account may not run this workflow.'}
          className="max-h-32 min-h-[40px] flex-1 resize-none bg-transparent px-2 py-2 text-[14px] outline-none"
          style={{ fieldSizing: 'content' } as React.CSSProperties}
        />
        <Button size="icon" className="h-9 w-9 rounded-lg" aria-label="Run" title="Run (Enter)" disabled={!canRun || busy || !q.trim() || !ver} onClick={() => void send()}>
          {busy ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />}
        </Button>
      </div>
      {err && <div role="alert" className="rounded-md border-l-[3px] border-danger-fg bg-danger-bg px-3 py-2 text-[13px] text-danger-fg">{err}</div>}

      {runId && (
        <div className="grid gap-4 border-t border-line-subtle pt-4" style={{ gridTemplateColumns: 'minmax(0,1fr) minmax(220px,300px)' }}>
          {/* the answer */}
          <div className="flex min-w-0 flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[12.5px] font-semibold text-ink-muted">Answer</span>
              {r && <DsPill p={stP(runSt(r))} />}
              <span className="flex-1" />
              {r && !active && addCase && (
                <Button size="xs" variant="quiet" onClick={() => addCase(r.input, r.answer)}>
                  Add to test set
                </Button>
              )}
              <Button size="xs" variant="quiet" onClick={() => openRun(runId)}>
                Open run
              </Button>
            </div>
            {!r || active ? (
              <div className="flex items-center gap-2 rounded-lg bg-surface-sunken px-3 py-3 text-[13px] text-ink-muted">
                <Loader2 size={14} className="animate-spin" /> Working through the steps…
              </div>
            ) : r.status === 'failed' ? (
              <div className="rounded-lg border-l-[3px] border-danger-fg bg-danger-bg px-3 py-3 text-[13.5px] text-danger-fg">{friendlyError(r.error ?? 'The run failed.').split('\nDetails:')[0]}</div>
            ) : (
              <div className="whitespace-pre-wrap rounded-lg bg-surface-sunken px-3.5 py-3 text-[14px] leading-relaxed text-ink-strong">{r.answer || '(no answer)'}</div>
            )}
          </div>
          {/* the steps */}
          <div className="flex flex-col gap-1.5">
            <span className="text-[12.5px] font-semibold text-ink-muted">Steps</span>
            {!steps.length && <span className="text-[12.5px] text-ink-subtle">Starting…</span>}
            {steps.map((s) => {
              const Icon = STEP_ICON[s.status] ?? Circle;
              return (
                <div key={s.node_id} className="flex items-center gap-2 text-[13px]">
                  <Icon size={15} className={cn('flex-none', s.status === 'done' ? 'text-success' : s.status === 'failed' ? 'text-danger-fg' : s.status === 'running' || s.status === 'waiting' ? 'animate-spin text-brand' : 'text-ink-subtle')} />
                  <span className="ellipsis text-ink-strong">{s.label}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
