/**
 * The questions of an evaluation run, master–detail: the list on the left;
 * on the right the selected question as a conversation (question, answer,
 * reference), how it was checked (facts, judge), and how it was answered —
 * for a workflow its graph coloured by the path it took and every step, for
 * an agent its model and tool calls. Nothing to open elsewhere to understand a result.
 */
import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, Circle, CircleSlash, Clock, Loader2, Sparkles, Wrench, XCircle } from 'lucide-react';
import type { EvalResult, EvalRun } from '@/api/platformEval';
import { getWfRun } from '@/api/platformWf';
import { fetchTrace, toTrace } from '@/api/platformLive';
import { Avatar, Formatted } from '@/components/common/chat';
import { JsonViewer } from '@/components/common/JsonViewer';
import { Button } from '@/components/ui/button';
import { Diagram } from '@/engine/Diagram';
import { DsPill } from '@/engine/ScreenView';
import type { DiagramSpec } from '@/engine/types';
import { friendlyError } from '@/lib/friendlyError';
import { cn } from '@/lib/utils';
import { runSpans } from '@/features/v35/monitoring/build';
import { wfMap } from '@/features/v35/workflows/canvas';
import type { WfCfg } from '@/features/v35/workflows/model';
import { isActiveWfRun, runToSim } from '@/features/v35/workflows/wfLive';
import { fmtMs, resultPill, score5 } from './evalView';

export interface EvalQuestionsProps {
  run: EvalRun;
  results: EvalResult[];
  tid: string | null;
  canEdit: boolean;
  go: { trace: (jobId: string) => void; wfRun: (wf: string, id: string) => void; playground?: (agent: string, q: string) => void; set: () => void };
  useAnswer?: (x: EvalResult) => void;
}

const busy = (x: EvalResult) => x.status === 'pending' || x.status === 'submitted' || x.status === 'answered';
const isErr = (x: EvalResult) => x.status === 'error' || (!!x.error && x.passed !== true);

function ResultIcon({ x }: { x: EvalResult }) {
  if (busy(x)) return <Loader2 size={15} className="animate-spin text-brand" />;
  if (x.passed) return <CheckCircle2 size={15} className="text-success" />;
  if (isErr(x)) return <XCircle size={15} className="text-warning-fg" />;
  return <XCircle size={15} className="text-danger-fg" />;
}

export function EvalQuestions({ run, results, tid, canEdit, go, useAnswer }: EvalQuestionsProps) {
  // the first problem is what one looks at first
  const firstProblem = results.find((x) => x.passed === false) ?? results[0];
  const [sel, setSel] = React.useState<string | null>(null);
  const x = results.find((r) => r.id === sel) ?? firstProblem;
  if (!results.length) return <div className="card p-8 text-center text-[13px] text-ink-muted">No questions to show.</div>;
  return (
    <div className="card flex h-[calc(100vh-200px)] min-h-[560px] overflow-hidden">
      {/* ---------------- questions */}
      <nav aria-label="Questions" className="flex w-[320px] flex-none flex-col overflow-auto border-r border-line-subtle bg-surface-sunken">
        {results.map((r) => {
          const on = x?.id === r.id;
          return (
            <button
              key={r.id}
              type="button"
              aria-current={on ? 'true' : undefined}
              onClick={() => setSel(r.id)}
              className={cn('flex items-start gap-2.5 border-b border-line-subtle px-4 py-3 text-left transition-colors', on ? 'bg-surface shadow-[inset_3px_0_0_var(--brand)]' : 'hover:bg-surface-hover')}
            >
              <span className="mt-0.5">
                <ResultIcon x={r} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="line-clamp-2 text-[13px] font-medium text-ink-strong">
                  {r.position + 1}. {r.question}
                </span>
                <span className="mt-1 flex items-center gap-2 text-[11.5px] text-ink-muted">
                  {r.checks?.length ? `${r.checks.filter((c) => c.ok).length}/${r.checks.length} facts` : ''}
                  {r.metrics?.latency_ms ? <span>{fmtMs(r.metrics.latency_ms)}</span> : null}
                </span>
              </span>
            </button>
          );
        })}
      </nav>
      {/* ---------------- the selected question */}
      {x && <QuestionDetail key={x.id} x={x} run={run} tid={tid} canEdit={canEdit} go={go} useAnswer={useAnswer} />}
    </div>
  );
}

function QuestionDetail({ x, run, tid, canEdit, go, useAnswer }: { x: EvalResult; run: EvalRun; tid: string | null; canEdit: boolean; go: EvalQuestionsProps['go']; useAnswer?: (x: EvalResult) => void }) {
  const wf = run.target_kind === 'workflow';
  const failed = x.passed === false || isErr(x);
  return (
    <div className="flex min-w-0 flex-1 flex-col overflow-auto">
      {/* header: result and actions */}
      <div className="flex flex-wrap items-center gap-2 border-b border-line-subtle px-5 py-3">
        <DsPill p={resultPill(x)} />
        {x.metrics?.latency_ms ? <span className="text-[12px] text-ink-muted">{fmtMs(x.metrics.latency_ms)}</span> : null}
        <span className="flex-1" />
        {!wf && run.agent_name && go.playground && (
          <Button size="xs" variant="quiet" onClick={() => go.playground!(run.agent_name!, x.question)}>
            Try in Playground
          </Button>
        )}
        {canEdit && x.case_id && (
          <Button size="xs" variant="quiet" onClick={go.set}>
            Edit in test set
          </Button>
        )}
        {canEdit && useAnswer && x.case_id && x.answer && x.status === 'scored' && !x.passed && (
          <Button size="xs" variant="quiet" onClick={() => useAnswer(x)}>
            Use as reference answer
          </Button>
        )}
        {x.wf_run_id && run.workflow_id ? (
          <Button size="xs" variant="quiet" onClick={() => go.wfRun(run.workflow_id!, x.wf_run_id!)}>
            Open run
          </Button>
        ) : x.job_id ? (
          <Button size="xs" variant="quiet" onClick={() => go.trace(x.job_id!)}>
            Full trace
          </Button>
        ) : null}
      </div>

      <div className="flex flex-col gap-5 px-5 py-5">
        {/* the conversation */}
        <div className="flex items-start justify-end gap-2.5">
          <div className="max-w-[80%] whitespace-pre-wrap rounded-2xl rounded-tr-md bg-brand px-4 py-2.5 text-[14px] leading-relaxed text-white">{x.question}</div>
          <Avatar who="user" />
        </div>
        <div className="flex items-start gap-2.5">
          <Avatar who="agent" />
          <div className={cn('min-w-0 max-w-[85%] rounded-2xl rounded-tl-md border px-4 py-3', failed ? 'border-[var(--danger-border)] bg-[var(--danger-bg)]' : 'border-line-subtle bg-surface')}>
            {busy(x) ? (
              <span className="inline-flex items-center gap-2 text-[13px] text-ink-muted">
                <Loader2 size={14} className="animate-spin" /> {x.status === 'pending' ? 'Waiting to start…' : 'Working on it…'}
              </span>
            ) : x.answer ? (
              <Formatted text={x.answer} />
            ) : (
              <span className="text-[13.5px] text-danger-fg">{friendlyError(x.error || 'No answer.').split('\nDetails:')[0]}</span>
            )}
          </div>
        </div>

        {/* how it was checked */}
        <section className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(260px,1fr))' }}>
          <div className="rounded-lg border border-line-subtle p-3.5">
            <div className="mb-1.5 text-[12px] font-semibold uppercase tracking-[.04em] text-ink-muted">Reference answer</div>
            <div className="text-[13.5px] text-ink-strong">{x.expected || <span className="text-ink-subtle">None (only the key facts are checked)</span>}</div>
          </div>
          <div className="rounded-lg border border-line-subtle p-3.5">
            <div className="mb-1.5 text-[12px] font-semibold uppercase tracking-[.04em] text-ink-muted">Key facts</div>
            {x.checks?.length ? (
              <div className="flex flex-wrap gap-1.5">
                {x.checks.map((c, i) => (
                  <span key={i} className={cn('inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[12.5px] font-medium', c.ok ? 'bg-success-bg text-success-fg' : 'bg-danger-bg text-danger-fg')}>
                    {c.ok ? <CheckCircle2 size={12} /> : <XCircle size={12} />}
                    {c.kind === 'excludes' ? 'not ' : ''}
                    {c.term}
                  </span>
                ))}
              </div>
            ) : (
              <span className="text-[13px] text-ink-subtle">{busy(x) ? 'Checked when the answer arrives' : 'None'}</span>
            )}
          </div>
          {(x.judge || x.reason) && (
            <div className="rounded-lg border border-line-subtle p-3.5" style={{ gridColumn: '1 / -1' }}>
              <div className="mb-1.5 flex items-center gap-3 text-[12px] font-semibold uppercase tracking-[.04em] text-ink-muted">
                {x.passed === false ? 'Why it failed' : 'AI judge'}
                {x.judge?.correctness != null && <span className="normal-case tracking-normal text-ink-strong">Correctness {score5(x.judge.correctness)}</span>}
                {x.judge?.grounding != null && <span className="normal-case tracking-normal text-ink-strong">Grounding {score5(x.judge.grounding)}</span>}
              </div>
              <div className="text-[13.5px] text-ink-body">{x.reason || x.judge?.reason || x.judge?.error || '—'}</div>
            </div>
          )}
        </section>

        {/* how it was answered */}
        <section className="flex flex-col gap-3">
          <div className="text-[14px] font-semibold text-ink-strong">How it was answered</div>
          {wf ? x.wf_run_id && tid ? <WfSteps tid={tid} runId={x.wf_run_id} /> : <Pending /> : x.job_id ? <AgentSteps jobId={x.job_id} /> : <Pending />}
        </section>
      </div>
    </div>
  );
}

const Pending = () => <div className="rounded-lg bg-surface-sunken px-4 py-3 text-[13px] text-ink-muted">Not started yet.</div>;

const STEP_ICON = { done: CheckCircle2, failed: XCircle, running: Loader2, waiting: Loader2, pending: Circle, skipped: CircleSlash } as const;

/** A workflow question: the graph as it ran (path coloured) and each step with what it produced. */
function WfSteps({ tid, runId }: { tid: string; runId: string }) {
  const q = useQuery({
    queryKey: ['eval-wf-run', tid, runId],
    queryFn: () => getWfRun(tid, runId),
    refetchInterval: (query) => (isActiveWfRun(query.state.data) ? 2000 : false),
  });
  const [open, setOpen] = React.useState<string | null>(null);
  const r = q.data;
  if (!r) return <Pending />;
  const sim = runToSim(r);
  const spec: DiagramSpec | null = r.cfg ? ({ ...wfMap(r.cfg as unknown as WfCfg, { test: { path: sim.path, running: sim.running, stepI: sim.stepI } }), minScale: 0.55 } as DiagramSpec) : null;
  const steps = (r.steps ?? []).slice().sort((a, b) => (a.seq ?? 1e9) - (b.seq ?? 1e9));
  return (
    <div className="flex flex-col gap-3">
      {spec && (
        <div className="rounded-lg border border-line-subtle bg-surface p-2">
          <Diagram spec={spec} />
        </div>
      )}
      <ol className="m-0 flex list-none flex-col gap-1.5 p-0">
        {steps.map((s, i) => {
          const Icon = STEP_ICON[s.status] ?? Circle;
          const unreached = s.seq == null && (r.status === 'failed' || r.status === 'cancelled');
          const detail = s.note || s.output;
          const isOpen = open === s.node_id;
          return (
            <li key={s.node_id} className="rounded-lg border border-line-subtle">
              <button type="button" onClick={() => setOpen(isOpen ? null : s.node_id)} className="flex w-full items-center gap-2.5 px-3 py-2 text-left">
                <span className="w-5 text-right text-[11.5px] tabular-nums text-ink-subtle">{s.seq != null ? i + 1 : ''}</span>
                <Icon size={15} className={cn('flex-none', s.status === 'done' ? 'text-success' : s.status === 'failed' ? 'text-danger-fg' : s.status === 'running' || s.status === 'waiting' ? 'animate-spin text-brand' : 'text-ink-subtle')} />
                <span className="min-w-0 flex-1">
                  <span className="text-[13px] font-semibold text-ink-strong">{s.label}</span>
                  <span className="ml-2 text-[11.5px] text-ink-muted">{s.kind}</span>
                  {detail && <span className="ellipsis block text-[12px] text-ink-muted">{detail}</span>}
                </span>
                <span className="whitespace-nowrap text-[11.5px] text-ink-muted">{unreached ? 'Not reached' : s.status === 'skipped' ? 'Not on this path' : s.status}</span>
              </button>
              {isOpen && (s.input || s.output) && (
                <div className="grid gap-3 border-t border-line-subtle px-3 py-3 lg:grid-cols-2">
                  {s.input && s.kind !== 'entry' && (
                    <div className="flex min-w-0 flex-col gap-1">
                      <span className="text-[11.5px] font-semibold text-ink-muted">Sent to the step</span>
                      <div className="max-h-48 overflow-auto whitespace-pre-wrap rounded-md bg-surface-sunken px-2.5 py-2 text-[12.5px]">{s.input}</div>
                    </div>
                  )}
                  {s.output && (
                    <div className="flex min-w-0 flex-col gap-1">
                      <span className="text-[11.5px] font-semibold text-ink-muted">What it produced</span>
                      <div className="max-h-48 overflow-auto whitespace-pre-wrap rounded-md bg-surface-sunken px-2.5 py-2 text-[12.5px]">{s.output}</div>
                    </div>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** An agent question: its model and tool calls, with what each tool returned. */
function AgentSteps({ jobId }: { jobId: string }) {
  const q = useQuery({ queryKey: ['eval-trace', jobId], queryFn: () => fetchTrace(jobId), staleTime: 30_000 });
  const [sel, setSel] = React.useState<string | null>(null);
  const d = q.data;
  if (!d) return q.isLoading ? <Pending /> : <div className="text-[13px] text-ink-muted">No step details were recorded for this answer.</div>;
  if (d.job.trace_status !== 'linked') return <div className="text-[13px] text-ink-muted">No step details were recorded for this answer.</div>;
  const t = toTrace(d);
  const selected = t.spans.find((s) => s.id === (sel ?? t.defaultSpan));
  return (
    <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <ol className="m-0 flex list-none flex-col gap-1 p-0">
        {runSpans(t, selected?.id ?? null, setSel).map((s, i) => {
          const span = t.spans[i];
          const Icon = span?.kind === 'Tool' ? Wrench : span?.kind === 'Queue wait' ? Clock : Sparkles;
          return (
            <li key={i}>
              <button type="button" onClick={s.onClick} className={cn('flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-[12.5px] hover:bg-surface-hover', s.selected && 'bg-brand-tint')}>
                <Icon size={14} className={span?.error ? 'text-danger-fg' : span?.kind === 'Tool' ? 'text-info' : 'text-brand'} />
                <span className="min-w-0 flex-1">
                  <span className="ellipsis block font-semibold text-ink-strong">{s.n}</span>
                  <span className="ellipsis block text-[11px] text-ink-muted">{s.sub}</span>
                </span>
                <span className="font-mono text-[11px] text-ink-muted">{s.d}</span>
              </button>
            </li>
          );
        })}
      </ol>
      {selected && (
        <div className="flex min-w-0 flex-col gap-2">
          <span className="text-[11.5px] font-semibold text-ink-muted">{selected.kind === 'Tool' ? `${selected.rawName} · input` : 'Input'}</span>
          <JsonViewer value={selected.input ?? null} maxHeight={180} />
          <span className="text-[11.5px] font-semibold text-ink-muted">Output</span>
          <JsonViewer value={selected.output ?? null} maxHeight={220} />
        </div>
      )}
    </div>
  );
}
