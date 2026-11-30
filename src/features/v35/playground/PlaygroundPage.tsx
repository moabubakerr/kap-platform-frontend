/**
 * Playground: run a real agent of a live tenant from the console and watch the
 * job — status, answer, then its trace once the gateway's calls are linked.
 * Jobs are submitted through the platform API (which asks KAP to call it back
 * when the job finishes), so they appear in Monitoring like any other job.
 */
import * as React from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { friendlyError } from '@/lib/friendlyError';
import { useQuery } from '@tanstack/react-query';
import { FlaskConical, Play, RotateCcw } from 'lucide-react';
import { useBase, useScope } from '@/app/shell/AppShell';
import { useAddToTestSet } from '@/features/v35/evals/addToSet';
import { useCrumbs } from '@/app/shell/crumbs';
import { errorMessage, fetchAgents, fetchTrace, submitJob, toTrace, type PlatformAgentSummary } from '@/api/platformLive';
import { PageHeadView, DsPill } from '@/engine/ScreenView';
import { statusPill } from '@/engine/build';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { EmptyState, Skeleton } from '@/components/common/primitives';
import { JsonViewer } from '@/components/common/JsonViewer';
import { Page } from '@/components/common/layout';
import { useAccess } from '@/v35/access';
import { runSpans } from '../monitoring/build';
import { TYPE_SHORT } from '../agents/fromKap';
import { cn } from '@/lib/utils';

const EXAMPLES = [
  'What was the non-hydrocarbon export share of total exports in 2019, and how does it compare with the target?',
  'What is the latest strategic food reserve coverage?',
  'Which indicators are currently below their target?',
];

const TERMINAL = new Set(['succeeded', 'failed', 'cancelled']);

/** Browser storage may be blocked (private windows): the playground works without it. */
const store = {
  read<T>(s: Storage, k: string): T | null {
    try {
      const v = s.getItem(k);
      return v ? (JSON.parse(v) as T) : null;
    } catch {
      return null;
    }
  },
  write(s: Storage, k: string, v: unknown) {
    try {
      s.setItem(k, JSON.stringify(v));
    } catch {
      /* not stored */
    }
  },
};

interface RunRef {
  jobId: string;
  agent: string;
  prompt: string;
  at: number;
}

export default function PlaygroundPage() {
  const scope = useScope();
  const project = scope.kind === 'project' ? scope.project : null;
  useCrumbs([]);
  if (!project?.live) {
    return (
      <Page>
        <PageHeadView head={{ title: 'Playground' }} />
        <EmptyState
          icon={<FlaskConical size={22} />}
          title="The playground runs real agents"
          body={`${project?.name ?? 'This tenant'} has no live connection yet. Switch to a live tenant to run agents.`}
        />
      </Page>
    );
  }
  return <Playground tenantId={project.tenantId} tenantKey={project.key} />;
}

function Playground({ tenantId, tenantKey }: { tenantId: string; tenantKey: 'sceai' | 'econ' | 'sandbox' | 'default' }) {
  const base = useBase();
  const nav = useNavigate();
  const access = useAccess(tenantKey);
  const addCase = useAddToTestSet(tenantId);
  const agents = useQuery({ queryKey: ['pg-agents', tenantId], queryFn: () => fetchAgents(tenantId), staleTime: 60_000 });
  // ?agent=<name or id> opens the playground on that agent (from Agents, evaluation results…); ?q= fills the prompt.
  const [params, setParams] = useSearchParams();
  const lastKey = `kap-console:playground:${tenantId}`;
  const [agentId, setAgentId] = React.useState('');
  const [prompt, setPrompt] = React.useState(() => params.get('q') ?? '');
  const [payload, setPayload] = React.useState('');
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [runs, setRuns] = React.useState<RunRef[]>(() => store.read<RunRef[]>(sessionStorage, `${lastKey}:runs`) ?? []);
  const [current, setCurrent] = React.useState<string | null>(() => runs[0]?.jobId ?? null);
  React.useEffect(() => store.write(sessionStorage, `${lastKey}:runs`, runs), [runs, lastKey]);

  const list = agents.data?.items ?? [];
  const agent: PlatformAgentSummary | undefined = list.find((a) => a.id === agentId) ?? list[0];
  React.useEffect(() => {
    if (agentId || !list.length) return;
    const want = params.get('agent') ?? store.read<string>(localStorage, `${lastKey}:agent`);
    setAgentId((want && list.find((a) => a.id === want || a.name === want)?.id) || list[0].id);
  }, [agentId, list, params, lastKey]);
  const choose = (id: string) => {
    setAgentId(id);
    const a = list.find((x) => x.id === id);
    if (!a) return;
    store.write(localStorage, `${lastKey}:agent`, a.name);
    setParams((p) => {
      const n = new URLSearchParams(p);
      n.set('agent', a.name);
      n.delete('q');
      return n;
    }, { replace: true });
  };
  const examples = agent && /indicator/i.test([agent.name, ...agent.collections].join(' ')) ? EXAMPLES : [];
  const isWorkflow = agent?.type === 'workflow';
  const mayRun = agent ? access.can('agent:execute', 'agent', agent.name) : false;

  async function run() {
    if (!agent) return;
    setError(null);
    const body: { user_prompt?: string; payload?: unknown } = {};
    if (prompt.trim()) body.user_prompt = prompt.trim();
    if (payload.trim()) {
      try {
        body.payload = JSON.parse(payload);
      } catch {
        setError('The payload is not valid JSON.');
        return;
      }
    }
    if (!body.user_prompt && body.payload === undefined) {
      setError(isWorkflow ? 'Enter a payload (and optionally a prompt).' : 'Enter a prompt.');
      return;
    }
    setSubmitting(true);
    try {
      const job = await submitJob(tenantId, agent.id, body);
      setRuns((r) => [{ jobId: job.id, agent: agent.name, prompt: body.user_prompt ?? JSON.stringify(body.payload), at: Date.now() }, ...r].slice(0, 10));
      setCurrent(job.id);
      setPrompt('');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSubmitting(false);
    }
  }

  // the conversation with the chosen agent, oldest first
  const thread = runs.filter((r) => !agent || r.agent === agent.name).slice().reverse();
  const endRef = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => endRef.current?.scrollIntoView({ block: 'end' }), [thread.length]);
  const open = (id: string, t?: string) => nav(`${base}/monitoring/runs/${id}${t ? `/${t}` : ''}`);

  return (
    <div className="flex max-w-[1440px] flex-col gap-4 px-8 pb-8 pt-3">
      {/* ---------------- agent */}
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="h1 mr-2">Playground</h1>
        {agents.isLoading ? (
          <Skeleton className="h-9 w-64" />
        ) : agents.isError ? (
          <div className="text-[13px] text-danger-fg">{friendlyError(errorMessage(agents.error)).split('\nDetails:')[0]}</div>
        ) : (
          <label className="flex items-center gap-2 text-[13px] text-ink-muted">
            Agent
            <select value={agent?.id ?? ''} onChange={(e) => choose(e.target.value)} className="h-9 min-w-[240px] rounded-card border border-line bg-surface px-2.5 text-[13.5px] font-medium text-ink-strong">
              {list.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {agent && (
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 text-[12px]">
            <span className="rounded-sm bg-surface-sunken px-1.5 py-0.5 text-ink-muted">{TYPE_SHORT[agent.type] ?? agent.type}</span>
            {agent.collections.map((c0) => (
              <span key={c0} className="rounded-[10px] bg-brand-tint px-2 py-0.5 font-medium text-brand">
                {c0}
              </span>
            ))}
            <span className="text-ink-muted">· {agent.allowed_tools.length} tools</span>
          </div>
        )}
        {agent && (
          <Button size="sm" variant="quiet" onClick={() => nav(`${base}/agents/${encodeURIComponent(agent.name)}`)}>
            Open agent
          </Button>
        )}
      </div>

      <div className="grid items-start gap-4" style={{ gridTemplateColumns: 'minmax(0,1fr) minmax(320px, 440px)' }}>
        {/* ---------------- conversation */}
        <div className="card flex min-h-[560px] flex-col">
          <div className="flex max-h-[62vh] flex-1 flex-col gap-4 overflow-auto p-5">
            {!thread.length && (
              <div className="m-auto flex max-w-md flex-col items-center gap-3 py-10 text-center">
                <span className="grid h-11 w-11 place-items-center rounded-full bg-brand-tint text-brand">
                  <FlaskConical size={20} />
                </span>
                <div className="text-[15px] font-semibold text-ink-strong">Ask {agent?.name ?? 'an agent'} a question</div>
                <div className="text-[13px] text-ink-muted">The answer appears here; how the agent got it appears on the right.</div>
                {!isWorkflow && examples.length > 0 && (
                  <div className="mt-1 flex flex-col gap-1.5">
                    {examples.map((x) => (
                      <button key={x} type="button" onClick={() => setPrompt(x)} className="rounded-card border border-line px-3 py-1.5 text-left text-[12.5px] text-ink-body hover:border-brand hover:text-brand">
                        {x}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            {thread.map((r) => (
              <Exchange
                key={r.jobId}
                r={r}
                selected={r.jobId === current}
                onSelect={() => setCurrent(r.jobId)}
                onOpen={(t) => open(r.jobId, t)}
                onAddCase={(q, a) => void addCase({ question: q, answer: a, source: 'playground' })}
              />
            ))}
            <div ref={endRef} />
          </div>
          {/* composer */}
          <div className="flex flex-col gap-2 border-t border-line-subtle p-3">
            {error && (
              <div role="alert" className="whitespace-pre-line rounded-card bg-danger-bg px-3 py-2 text-[13px] text-danger-fg">
                {friendlyError(error)}
              </div>
            )}
            {isWorkflow && (
              <textarea value={payload} onChange={(e) => setPayload(e.target.value)} rows={3} placeholder='Input (JSON), e.g. {"question": "…"}' className="resize-y rounded-card border border-line bg-surface px-3 py-2 font-mono text-[12.5px] outline-none focus-visible:shadow-focus" />
            )}
            <div className="flex items-end gap-2">
              <textarea
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    if (mayRun && !submitting) void run();
                  }
                }}
                rows={2}
                placeholder={mayRun ? 'Ask a question… (Enter to send, Shift+Enter for a new line)' : `Your account may not run ${agent?.name ?? 'this agent'}.`}
                disabled={!mayRun}
                className="min-h-[44px] flex-1 resize-y rounded-card border border-line bg-surface px-3 py-2.5 text-[14px] leading-relaxed outline-none focus-visible:shadow-focus disabled:bg-surface-sunken"
              />
              <Button size="md" className="h-[44px]" onClick={() => void run()} disabled={!agent || submitting || !mayRun}>
                <Play size={15} />
                {submitting ? 'Sending…' : 'Send'}
              </Button>
            </div>
          </div>
        </div>

        {/* ---------------- how it answered */}
        <div className="flex min-w-0 flex-col gap-3">
          {current ? (
            <TracePanel key={current} jobId={current} onOpen={(t) => open(current, t)} />
          ) : (
            <div className="card p-5 text-[13px] text-ink-muted">How the agent answered (its steps, the tools it called and what they returned) appears here.</div>
          )}
        </div>
      </div>
    </div>
  );
}

/** Same polling for a job in every part of the page: until it is final and its trace linked. */
function useRun(jobId: string) {
  const started = React.useRef(Date.now());
  return useQuery({
    queryKey: ['pg-run', jobId],
    queryFn: () => fetchTrace(jobId),
    refetchInterval: (query) => {
      const d = query.state.data;
      if (!d) return 1500;
      if (!TERMINAL.has(d.job.status)) return 1500;
      if (d.job.trace_status === 'pending' && Date.now() - started.current < 90_000) return 2500;
      return false;
    },
  });
}

/** One question and its answer, chat style. */
function Exchange({ r, selected, onSelect, onOpen, onAddCase }: { r: RunRef; selected: boolean; onSelect: () => void; onOpen: (tab?: string) => void; onAddCase: (question: string, answer: string | null) => void }) {
  const q = useRun(r.jobId);
  const d = q.data;
  const done = !!d && TERMINAL.has(d.job.status);
  const t = d ? toTrace(d) : null;
  return (
    <div className="flex flex-col gap-2">
      <div className="ml-auto max-w-[80%] whitespace-pre-wrap rounded-[14px] rounded-br-[4px] bg-brand px-3.5 py-2 text-[14px] text-white">{r.prompt}</div>
      <div
        role="button"
        tabIndex={0}
        aria-pressed={selected}
        onClick={onSelect}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onSelect();
          }
        }}
        className={cn('mr-auto flex max-w-[88%] cursor-pointer flex-col gap-2 rounded-[14px] rounded-bl-[4px] border px-3.5 py-2.5 focus-visible:shadow-focus focus-visible:outline-none', selected ? 'border-brand bg-surface' : 'border-line-subtle bg-surface-sunken hover:border-line')}
      >
        {!d ? (
          <span className="text-[13px] text-ink-muted">Sending…</span>
        ) : !done ? (
          <span className="inline-flex items-center gap-2 text-[13px] text-ink-muted">
            <RotateCcw size={13} className="animate-spin" />
            {d.job.status === 'waiting' ? 'Waiting for a worker…' : 'Thinking: planning and calling tools…'}
          </span>
        ) : d.job.status === 'failed' ? (
          <span className="whitespace-pre-line text-[13.5px] text-danger-fg">{friendlyError(d.job.error ?? 'The agent could not answer.').split('\nDetails:')[0]}</span>
        ) : (
          <span className="whitespace-pre-wrap text-[14px] leading-relaxed text-ink-strong">{d.job.result || '(no answer)'}</span>
        )}
        {done && t && (
          <div className="flex flex-wrap items-center gap-2 text-[12px] text-ink-muted">
            <DsPill p={statusPill(t.statusLabel)} />
            <span>{t.duration}</span>
            <span className="flex-1" />
            {d!.job.user_prompt && (
              <button type="button" onClick={(e) => { e.stopPropagation(); onAddCase(d!.job.user_prompt!, d!.job.status === 'succeeded' ? (d!.job.result ?? null) : null); }} className="font-medium text-brand hover:underline">
                Add to test set
              </button>
            )}
            <button type="button" onClick={(e) => { e.stopPropagation(); onOpen(); }} className="font-medium text-brand hover:underline">
              Details
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

/** How the selected answer was made: the steps, tools and what they returned. */
function TracePanel({ jobId, onOpen }: { jobId: string; onOpen: (tab?: string) => void }) {
  const [sel, setSel] = React.useState<string | null>(null);
  const d = useRun(jobId).data;
  if (!d) return <Skeleton className="h-64" />;
  const done = TERMINAL.has(d.job.status);
  const t = toTrace(d);
  const linked = d.job.trace_status === 'linked';
  const selected = t.spans.find((s) => s.id === (sel ?? t.defaultSpan));
  return (
    <div className="card flex flex-col gap-3 p-4">
      <div className="flex items-center gap-2">
        <span className="text-[14px] font-semibold text-ink-strong">How it answered</span>
        <span className="flex-1" />
        <Button size="xs" variant="quiet" onClick={() => onOpen('trace')}>
          Full trace
        </Button>
      </div>
      {!done ? (
        <div className="text-[13px] text-ink-muted">The steps appear when the answer is ready.</div>
      ) : linked ? (
        <>
          <div className="text-[12px] text-ink-muted">
            {d.trace.totals.model_calls} model calls · {d.trace.totals.tool_calls} tool calls · {d.trace.totals.prompt_tokens.toLocaleString('en-GB')} tokens in
          </div>
          <div className="overflow-hidden rounded-card border border-line-subtle">
            {runSpans(t, selected?.id ?? null, setSel).map((s, i) => (
              <button key={i} type="button" onClick={s.onClick} className={cn('grid w-full items-center gap-2 border-t border-line-subtle px-3 py-1.5 text-left text-[12.5px] first:border-t-0 hover:bg-surface-hover', s.selected && 'bg-brand-tint')} style={{ gridTemplateColumns: 'minmax(0,1fr) 60px' }}>
                <div className="min-w-0">
                  <div className="ellipsis font-semibold text-ink-strong">{s.n}</div>
                  <div className="ellipsis text-[11px] text-ink-muted">{s.sub}</div>
                </div>
                <div className="text-right font-mono text-xs">{s.d}</div>
              </button>
            ))}
          </div>
          {selected && (
            <div className="flex flex-col gap-2">
              <div className="text-xs font-semibold text-ink-muted">{selected.kind === 'Tool' ? `${selected.rawName} · input` : 'Input'}</div>
              <JsonViewer value={selected.input ?? null} maxHeight={200} />
              <div className="text-xs font-semibold text-ink-muted">Output</div>
              <JsonViewer value={selected.output ?? null} maxHeight={240} />
            </div>
          )}
        </>
      ) : d.job.trace_status === 'pending' ? (
        <Badge tone="info">
          <RotateCcw size={12} className="animate-spin" /> Linking the steps…
        </Badge>
      ) : (
        <div className="text-[13px] text-ink-muted">No step details were recorded for this answer.</div>
      )}
    </div>
  );
}

