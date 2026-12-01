/**
 * The questions of an evaluation run, master–detail: the list on the left;
 * on the right the selected question — its answer beside the reference, how
 * it was checked (key facts, judge) and how it was answered: for a workflow
 * its graph coloured by the path it took, with every step selectable (from the
 * graph or the list) and shown in a side panel; for an agent its model and
 * tool calls. Nothing to open elsewhere to understand a result.
 */
import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, Circle, CircleDashed, CircleSlash, Clock, Sparkles, Wrench, XCircle } from 'lucide-react';
import type { EvalResult, EvalRun } from '@/api/platformEval';
import { getWfRun, type WfRunRec, type WfRunStep } from '@/api/platformWf';
import { fetchTrace, toTrace } from '@/api/platformLive';
import { Avatar, Formatted } from '@/components/common/chat';
import { JsonViewer } from '@/components/common/JsonViewer';
import { Button } from '@/components/ui/button';
import { Diagram } from '@/engine/Diagram';
import { DsPill } from '@/engine/ScreenView';
import type { Action, DiagramSpec } from '@/engine/types';
import { friendlyError } from '@/lib/friendlyError';
import { cn } from '@/lib/utils';
import { runSpans } from '@/features/v35/monitoring/build';
import { wfMap } from '@/features/v35/workflows/canvas';
import type { WfCfg } from '@/features/v35/workflows/model';
import { KL } from '@/features/v35/workflows/model';
import { isActiveWfRun, runToSim } from '@/features/v35/workflows/wfLive';
import { fmtMs, resultPill, score5 } from './evalView';

export interface EvalQuestionsProps {
  run: EvalRun;
  results: EvalResult[];
  /** All / Wrong answers / Errors, shown at the top of the list */
  filters?: Action[];
  tid: string | null;
  canEdit: boolean;
  go: { trace: (jobId: string) => void; wfRun: (wf: string, id: string) => void; playground?: (agent: string, q: string) => void; set: () => void };
  useAnswer?: (x: EvalResult) => void;
}

const busy = (x: EvalResult) => x.status === 'pending' || x.status === 'submitted' || x.status === 'answered';
const isErr = (x: EvalResult) => x.status === 'error' || (!!x.error && x.passed !== true);

/** One calm marker per state: no spinners in lists. */
function ResultIcon({ x }: { x: EvalResult }) {
  if (busy(x)) return <CircleDashed size={16} className="text-ink-subtle" aria-label="In progress" />;
  if (x.passed) return <CheckCircle2 size={16} className="text-success" aria-label="Passed" />;
  if (isErr(x)) return <XCircle size={16} className="text-warning-fg" aria-label="Error" />;
  return <XCircle size={16} className="text-danger-fg" aria-label="Failed" />;
}

const Label = ({ children }: { children: React.ReactNode }) => <div className="mb-2 text-[11.5px] font-semibold uppercase tracking-[.05em] text-ink-muted">{children}</div>;

export function EvalQuestions({ run, results, filters, tid, canEdit, go, useAnswer }: EvalQuestionsProps) {
  const firstProblem = results.find((x) => x.passed === false) ?? results[0];
  const [sel, setSel] = React.useState<string | null>(null);
  const x = results.find((r) => r.id === sel) ?? firstProblem;
  return (
    <div className="flex items-start gap-6">
      {/* ---------------- questions: stays in view while the page scrolls */}
      <nav aria-label="Questions" className="sticky top-4 flex max-h-[calc(100vh-120px)] w-[300px] flex-none flex-col overflow-hidden rounded-xl border border-line-subtle bg-surface">
        {filters && filters.length > 0 && (
          <div className="flex gap-1 border-b border-line-subtle p-1.5">
            {filters.map((f) => (
              <button
                key={f.l}
                type="button"
                aria-pressed={f.v === 'primary'}
                onClick={f.f}
                className={cn('flex-1 whitespace-nowrap rounded-md px-2 py-1.5 text-[12px] font-medium transition-colors', f.v === 'primary' ? 'bg-brand-tint text-brand' : 'text-ink-muted hover:bg-surface-hover')}
              >
                {f.l}
              </button>
            ))}
          </div>
        )}
        <div className="flex flex-col overflow-auto">
        {!results.length && <div className="px-4 py-6 text-center text-[13px] text-ink-muted">No questions to show.</div>}
        {results.map((r) => {
          const on = x?.id === r.id;
          return (
            <button
              key={r.id}
              type="button"
              aria-current={on ? 'true' : undefined}
              onClick={() => setSel(r.id)}
              className={cn('flex items-start gap-3 border-b border-line-subtle px-4 py-3 text-left transition-colors', on ? 'bg-surface shadow-[inset_3px_0_0_var(--brand)]' : 'hover:bg-surface-hover')}
            >
              <span className="mt-px">
                <ResultIcon x={r} />
              </span>
              <span className="min-w-0 flex-1">
                <span className={cn('line-clamp-2 text-[13px] text-ink-strong', on && 'font-semibold')}>{r.question}</span>
                <span className="mt-1 flex items-center gap-2 text-[11.5px] text-ink-muted">
                  <span>#{r.position + 1}</span>
                  {busy(r) ? <span>In progress</span> : r.checks?.length ? <span>{r.checks.filter((c) => c.ok).length}/{r.checks.length} facts</span> : null}
                  {r.metrics?.latency_ms ? <span>· {fmtMs(r.metrics.latency_ms)}</span> : null}
                </span>
              </span>
            </button>
          );
        })}
        </div>
      </nav>
      {x && <QuestionDetail key={x.id} x={x} run={run} tid={tid} canEdit={canEdit} go={go} useAnswer={useAnswer} />}
    </div>
  );
}

function Score({ label, v }: { label: string; v: number | null | undefined }) {
  if (v == null) return null;
  const tone = v >= 4 ? 'bg-success-bg text-success-fg' : v >= 3 ? 'bg-warning-bg text-warning-fg' : 'bg-danger-bg text-danger-fg';
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[12px]', tone)}>
      {label} <strong className="tabular-nums">{score5(v)}</strong>
    </span>
  );
}

function QuestionDetail({ x, run, tid, canEdit, go, useAnswer }: { x: EvalResult; run: EvalRun; tid: string | null; canEdit: boolean; go: EvalQuestionsProps['go']; useAnswer?: (x: EvalResult) => void }) {
  const wf = run.target_kind === 'workflow';
  const failed = x.passed === false || isErr(x);
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      {/* the question, its result and the actions */}
      <header className="flex flex-col gap-2 pb-3">
        <div className="flex items-center gap-2 text-[12px] text-ink-muted">
          <span>Question {x.position + 1}</span>
          <DsPill p={resultPill(x)} />
          {x.metrics?.latency_ms ? <span>· {fmtMs(x.metrics.latency_ms)}</span> : null}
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
              Use as reference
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
      </header>

      <div className="flex flex-col gap-5">
        {/* the exchange, as a conversation */}
        <section className="flex flex-col gap-4 rounded-xl bg-surface-sunken px-5 py-5">
          {/* the question */}
          <div className="flex items-end justify-end gap-2.5">
            <div className="max-w-[78%] rounded-2xl rounded-br-md bg-brand px-4 py-2.5 text-[14px] leading-relaxed text-white shadow-sm">{x.question}</div>
            <Avatar who="user" />
          </div>
          {/* the answer */}
          <div className="flex items-start gap-2.5">
            <Avatar who="agent" />
            <div className="flex min-w-0 max-w-[85%] flex-col gap-1.5">
              <div className="flex items-center gap-2 text-[12px] text-ink-muted">
                <span className="font-semibold text-ink-strong">{wf ? (run.agent_name ?? 'Workflow') : (run.agent_name ?? 'Agent')}</span>
                {x.metrics?.latency_ms ? <span>{fmtMs(x.metrics.latency_ms)}</span> : null}
              </div>
              <div className={cn('rounded-2xl rounded-tl-md border bg-surface px-4 py-3 shadow-sm', failed ? 'border-[var(--danger-border)]' : 'border-line-subtle')}>
                {busy(x) ? (
                  <span className="inline-flex items-center gap-1.5 text-[13px] text-ink-muted">
                    {[0, 1, 2].map((i) => (
                      <span key={i} className="h-1.5 w-1.5 rounded-full bg-ink-subtle" style={{ opacity: 0.4 + i * 0.25 }} />
                    ))}
                    <span className="ml-1">{x.status === 'pending' ? 'Waiting to start' : 'Answering'}</span>
                  </span>
                ) : x.answer ? (
                  <Formatted text={x.answer} />
                ) : (
                  <span className="text-[13.5px] text-danger-fg">{friendlyError(x.error || 'No answer.').split('\nDetails:')[0]}</span>
                )}
              </div>

              {/* the review, attached to the answer */}
              {!busy(x) && (
                <div className="mt-1 flex flex-col overflow-hidden rounded-xl border border-line-subtle bg-surface">
                  <div className={cn('flex items-center gap-2 px-4 py-2 text-[12.5px] font-semibold', x.passed ? 'bg-success-bg text-success-fg' : isErr(x) ? 'bg-warning-bg text-warning-fg' : 'bg-danger-bg text-danger-fg')}>
                    {x.passed ? <CheckCircle2 size={14} /> : <XCircle size={14} />}
                    {x.passed ? 'Passed the review' : isErr(x) ? 'Could not be reviewed' : 'Failed the review'}
                  </div>
                  <div className="flex flex-col gap-3 px-4 py-3">
                    {x.expected && (
                      <div>
                        <Label>Expected</Label>
                        <div className="border-l-2 border-line pl-3 text-[13.5px] leading-relaxed text-ink-body">{x.expected}</div>
                      </div>
                    )}
                    {x.checks?.length ? (
                      <div>
                        <Label>Key facts</Label>
                        <div className="flex flex-wrap gap-1.5">
                          {x.checks.map((c, i) => (
                            <span key={i} className={cn('inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[12.5px] font-medium', c.ok ? 'bg-success-bg text-success-fg' : 'bg-danger-bg text-danger-fg')}>
                              {c.ok ? <CheckCircle2 size={12} /> : <XCircle size={12} />}
                              {c.kind === 'excludes' ? 'not ' : ''}
                              {c.term}
                            </span>
                          ))}
                        </div>
                      </div>
                    ) : null}
                    {(x.judge || x.reason) && (
                      <div>
                        <div className="mb-2 flex flex-wrap items-center gap-2">
                          <span className="mr-1 text-[11.5px] font-semibold uppercase tracking-[.05em] text-ink-muted">AI judge</span>
                          <Score label="Correctness" v={x.judge?.correctness} />
                          <Score label="Grounding" v={x.judge?.grounding} />
                        </div>
                        {(x.reason || x.judge?.reason || x.judge?.error) && <div className="text-[13px] leading-relaxed text-ink-body">{x.reason || x.judge?.reason || x.judge?.error}</div>}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* how it was answered */}
        <section className="flex flex-col gap-3">
          <div className="text-[15px] font-semibold text-ink-strong">How it was answered</div>
          {wf ? x.wf_run_id && tid ? <WfSteps tid={tid} runId={x.wf_run_id} /> : <Pending /> : x.job_id ? <AgentCalls jobId={x.job_id} /> : <Pending />}
        </section>
      </div>
    </div>
  );
}

const Pending = () => <div className="rounded-lg bg-surface-sunken px-4 py-3 text-[13px] text-ink-muted">Not started yet.</div>;

const STEP_ICON = { done: CheckCircle2, failed: XCircle, running: CircleDashed, waiting: CircleDashed, pending: Circle, skipped: CircleSlash } as const;
const stepTone = (s: WfRunStep) => (s.status === 'done' ? 'text-success' : s.status === 'failed' ? 'text-danger-fg' : s.status === 'running' || s.status === 'waiting' ? 'text-brand' : 'text-ink-subtle');
const stepState = (s: WfRunStep, r: WfRunRec) =>
  s.seq == null && (r.status === 'failed' || r.status === 'cancelled') ? 'Not reached' : s.status === 'skipped' ? 'Not on this path' : ({ done: 'Done', failed: 'Failed', running: 'Running', waiting: 'Waiting for a person', pending: 'Pending', skipped: 'Skipped' } as const)[s.status];

/**
 * A workflow question: the graph as it ran (path coloured, steps clickable),
 * the steps in order, and the selected step's details beside them.
 */
function WfSteps({ tid, runId }: { tid: string; runId: string }) {
  const q = useQuery({
    queryKey: ['eval-wf-run', tid, runId],
    queryFn: () => getWfRun(tid, runId),
    refetchInterval: (query) => (isActiveWfRun(query.state.data) ? 2000 : false),
  });
  const [sel, setSel] = React.useState<string | null>(null);
  const r = q.data;
  if (!r) return <Pending />;
  const steps = (r.steps ?? []).slice().sort((a, b) => (a.seq ?? 1e9) - (b.seq ?? 1e9));
  // default: the failed step, else the first agent step, else the first step
  const pick = steps.find((s) => s.status === 'failed') ?? steps.find((s) => s.kind === 'agent' && s.seq != null) ?? steps[0];
  const cur = steps.find((s) => s.node_id === sel) ?? pick;
  const sim = runToSim(r);
  let spec: DiagramSpec | null = null;
  if (r.cfg) {
    const m = wfMap(r.cfg as unknown as WfCfg, { test: { path: sim.path, running: sim.running, stepI: sim.stepI }, sel: cur ? 'n:' + cur.node_id : null });
    spec = { nodes: m.nodes.map((n) => ({ ...n, click: n.id.startsWith('n:') ? () => setSel(n.id.slice(2)) : undefined })), edges: m.edges, minScale: 0.55 } as DiagramSpec;
  }
  return (
    <div className="flex flex-col gap-3">
      {spec && (
        <div className="rounded-lg border border-line-subtle bg-[var(--surface-page)] p-2">
          <Diagram spec={spec} />
        </div>
      )}
      <div className="grid gap-3" style={{ gridTemplateColumns: 'minmax(220px,280px) minmax(0,1fr)' }}>
        {/* the steps */}
        <ol className="m-0 flex list-none flex-col gap-1 p-0">
          {steps.map((s) => {
            const Icon = STEP_ICON[s.status] ?? Circle;
            const on = cur?.node_id === s.node_id;
            return (
              <li key={s.node_id}>
                <button
                  type="button"
                  aria-pressed={on}
                  onClick={() => setSel(s.node_id)}
                  className={cn('flex w-full items-center gap-2.5 rounded-lg border px-3 py-2 text-left transition-colors', on ? 'border-brand bg-brand-tint' : 'border-transparent hover:bg-surface-hover')}
                >
                  <Icon size={15} className={cn('flex-none', stepTone(s))} />
                  <span className="min-w-0 flex-1">
                    <span className="ellipsis block text-[13px] font-semibold text-ink-strong">{s.label}</span>
                    <span className="block text-[11.5px] text-ink-muted">
                      {KL[s.kind] ?? s.kind} · {stepState(s, r)}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
        {/* the selected step */}
        {cur && <StepDetail s={cur} r={r} />}
      </div>
    </div>
  );
}

function StepDetail({ s, r }: { s: WfRunStep; r: WfRunRec }) {
  const box = 'max-h-56 overflow-auto whitespace-pre-wrap rounded-md bg-surface-sunken px-3 py-2.5 text-[13px] leading-relaxed text-ink-body';
  const took = s.started_at && s.finished_at ? fmtMs(Date.parse(s.finished_at) - Date.parse(s.started_at)) : null;
  return (
    <div className="flex min-w-0 flex-col gap-3 rounded-lg border border-line-subtle bg-surface p-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[14px] font-semibold text-ink-strong">{s.label}</span>
        <span className="text-[12px] text-ink-muted">
          {KL[s.kind] ?? s.kind} · {stepState(s, r)}
          {took ? ` · ${took}` : ''}
          {s.attempts > 1 ? ` · attempt ${s.attempts}` : ''}
        </span>
      </div>
      {s.note && (
        <div>
          <Label>{s.status === 'failed' ? 'What went wrong' : 'Result'}</Label>
          <div className={cn('text-[13.5px]', s.status === 'failed' ? 'text-danger-fg' : 'text-ink-body')}>{s.status === 'failed' ? friendlyError(s.note).split('\nDetails:')[0] : s.note}</div>
        </div>
      )}
      {s.chosen?.length ? (
        <div>
          <Label>Paths taken</Label>
          <div className="text-[13px] text-ink-body">{s.chosen.join(', ')}</div>
        </div>
      ) : null}
      {s.input && s.kind !== 'entry' && (
        <div>
          <Label>{s.kind === 'agent' || s.kind === 'aggregate' ? 'Sent to the agent' : 'Input'}</Label>
          <div className={box}>{s.input}</div>
        </div>
      )}
      {s.output && (
        <div>
          <Label>{s.kind === 'entry' ? 'Request' : 'Output'}</Label>
          <div className={box}>{s.output}</div>
        </div>
      )}
      {/* an agent step: what the agent itself did */}
      {s.job_id && (
        <div>
          <Label>Inside the agent</Label>
          <AgentCalls jobId={s.job_id} compact />
        </div>
      )}
      {!s.note && !s.input && !s.output && !s.job_id && <div className="text-[13px] text-ink-subtle">{s.seq == null ? 'This step did not run.' : 'Nothing was recorded for this step.'}</div>}
    </div>
  );
}

/** An agent's model and tool calls, with the selected call's input and output. */
function AgentCalls({ jobId, compact }: { jobId: string; compact?: boolean }) {
  const q = useQuery({ queryKey: ['eval-trace', jobId], queryFn: () => fetchTrace(jobId), staleTime: 30_000 });
  const [sel, setSel] = React.useState<string | null>(null);
  const d = q.data;
  if (!d) return q.isLoading ? <div className="text-[13px] text-ink-muted">Loading the calls…</div> : <div className="text-[13px] text-ink-muted">No call details were recorded.</div>;
  if (d.job.trace_status !== 'linked') return <div className="text-[13px] text-ink-muted">No call details were recorded.</div>;
  const t = toTrace(d);
  const selected = t.spans.find((s) => s.id === (sel ?? t.defaultSpan));
  return (
    <div className={cn('grid gap-3', compact ? '' : 'lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]')}>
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
          <JsonViewer value={selected.input ?? null} maxHeight={160} />
          <span className="text-[11.5px] font-semibold text-ink-muted">Output</span>
          <JsonViewer value={selected.output ?? null} maxHeight={200} />
        </div>
      )}
    </div>
  );
}
