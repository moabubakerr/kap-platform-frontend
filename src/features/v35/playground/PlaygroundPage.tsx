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
import { Bot, Clock, Copy, FlaskConical, MessageSquarePlus, PanelRightClose, PanelRightOpen, RotateCcw, Send, Sparkles, User, Wrench } from 'lucide-react';
import { toast } from 'sonner';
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

/**
 * An answer's text with the light formatting models write: **bold**, `code`,
 * bullet and numbered lists, paragraphs. Built as elements (never as HTML).
 */
function Formatted({ text }: { text: string }) {
  const inline = (s: string, key: string) =>
    s.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((p, i) =>
      p.startsWith('**') && p.endsWith('**') ? (
        <strong key={key + i}>{p.slice(2, -2)}</strong>
      ) : p.startsWith('`') && p.endsWith('`') ? (
        <code key={key + i} className="rounded bg-surface-sunken px-1 font-mono text-[12.5px]">
          {p.slice(1, -1)}
        </code>
      ) : (
        <React.Fragment key={key + i}>{p}</React.Fragment>
      ),
    );
  const blocks: React.ReactNode[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  const flush = () => {
    if (!list) return;
    const L = list;
    blocks.push(
      L.ordered ? (
        <ol key={'b' + blocks.length} className="ml-5 list-decimal space-y-1">{L.items.map((t, i) => <li key={i}>{inline(t, 'o' + i)}</li>)}</ol>
      ) : (
        <ul key={'b' + blocks.length} className="ml-5 list-disc space-y-1">{L.items.map((t, i) => <li key={i}>{inline(t, 'u' + i)}</li>)}</ul>
      ),
    );
    list = null;
  };
  for (const line of text.split('\n')) {
    const b = /^\s*[-*•]\s+(.*)$/.exec(line);
    const n = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (b || n) {
      const ordered = !!n;
      if (!list || list.ordered !== ordered) {
        flush();
        list = { ordered, items: [] };
      }
      list.items.push((b ?? n)![1]);
      continue;
    }
    flush();
    if (!line.trim()) continue;
    const h = /^#{1,4}\s+(.*)$/.exec(line);
    blocks.push(h ? <div key={'b' + blocks.length} className="font-semibold text-ink-strong">{inline(h[1], 'h')}</div> : <p key={'b' + blocks.length}>{inline(line, 'p' + blocks.length)}</p>);
  }
  flush();
  return <div className="flex flex-col gap-2 text-[14px] leading-relaxed text-ink-strong [&_p]:m-0">{blocks}</div>;
}

const Avatar = ({ who }: { who: 'user' | 'agent' }) => (
  <span className={cn('grid h-8 w-8 flex-none place-items-center rounded-full', who === 'user' ? 'bg-surface-sunken text-ink-muted' : 'bg-brand text-white')}>
    {who === 'user' ? <User size={15} /> : <Bot size={15} />}
  </span>
);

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
  React.useEffect(() => {
    store.write(sessionStorage, `${lastKey}:runs`, runs);
  }, [runs, lastKey]);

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

  /** Send the message box, or `again` (Ask again on an earlier question). */
  async function run(again?: string) {
    if (!agent) return;
    setError(null);
    const body: { user_prompt?: string; payload?: unknown } = {};
    const text = (again ?? prompt).trim();
    if (text) body.user_prompt = text;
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
      setRuns((r) => [{ jobId: job.id, agent: agent.name, prompt: body.user_prompt ?? JSON.stringify(body.payload), at: Date.now() }, ...r].slice(0, 20));
      setCurrent(job.id);
      if (again === undefined) setPrompt('');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSubmitting(false);
    }
  }

  // the conversation with the chosen agent, oldest first
  const thread = runs.filter((r) => !agent || r.agent === agent.name).slice().reverse();
  const endRef = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [thread.length]);
  const open = (id: string, t?: string) => nav(`${base}/monitoring/runs/${id}${t ? `/${t}` : ''}`);
  const [showDetails, setShowDetails] = React.useState(true);
  const newConversation = () => {
    if (!agent) return;
    setRuns((r) => r.filter((x) => x.agent !== agent.name));
    setCurrent(null);
  };

  return (
    <div className="flex max-w-[1440px] flex-col gap-4 px-8 pb-6 pt-3">
      {/* ---------------- agent */}
      <div className="card flex flex-wrap items-center gap-3 px-4 py-3">
        <span className="grid h-10 w-10 flex-none place-items-center rounded-xl bg-brand text-white">
          <Bot size={19} />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          {agents.isLoading ? (
            <Skeleton className="h-8 w-64" />
          ) : agents.isError ? (
            <div className="text-[13px] text-danger-fg">{friendlyError(errorMessage(agents.error)).split('\nDetails:')[0]}</div>
          ) : (
            <select aria-label="Agent" value={agent?.id ?? ''} onChange={(e) => choose(e.target.value)} className="h-8 w-fit min-w-[240px] max-w-full cursor-pointer rounded-md border border-transparent bg-transparent px-1 text-[16px] font-semibold text-ink-strong hover:border-line focus:border-brand focus:shadow-focus focus:outline-none">
              {list.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          )}
          {agent && (
            <div className="flex flex-wrap items-center gap-1.5 px-1 text-[12px]">
              <span className="text-ink-muted">{TYPE_SHORT[agent.type] ?? agent.type}</span>
              {agent.collections.map((c0) => (
                <span key={c0} className="rounded-full bg-brand-tint px-2 py-0.5 font-medium text-brand">
                  {c0}
                </span>
              ))}
              <span className="text-ink-muted">· {agent.allowed_tools.length} tools · {agent.model_ref}</span>
            </div>
          )}
        </div>
        {thread.length > 0 && (
          <Button size="sm" variant="quiet" onClick={newConversation}>
            <MessageSquarePlus size={14} />
            New conversation
          </Button>
        )}
        {agent && (
          <Button size="sm" variant="quiet" onClick={() => nav(`${base}/agents/${encodeURIComponent(agent.name)}`)}>
            Open agent
          </Button>
        )}
      </div>

      {/* one workspace: the conversation, and the details of the selected answer beside it */}
      <div className="card flex h-[calc(100vh-215px)] min-h-[540px] overflow-hidden">
        {/* ---------------- conversation */}
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex flex-1 flex-col gap-5 overflow-auto bg-[var(--surface-page)] px-5 py-5">
            {!thread.length && (
              <div className="m-auto flex max-w-lg flex-col items-center gap-3 py-8 text-center">
                <span className="grid h-12 w-12 place-items-center rounded-2xl bg-brand-tint text-brand">
                  <Sparkles size={22} />
                </span>
                <div className="text-[17px] font-semibold text-ink-strong">Ask {agent?.name ?? 'an agent'} anything</div>
                <div className="text-[13px] text-ink-muted">Every answer comes with the steps behind it.</div>
                {!isWorkflow && examples.length > 0 && (
                  <div className="mt-2 grid w-full gap-2">
                    {examples.map((x) => (
                      <button key={x} type="button" onClick={() => setPrompt(x)} className="rounded-lg border border-line bg-surface px-3.5 py-2.5 text-left text-[13px] text-ink-body shadow-sm transition-colors hover:border-brand hover:text-brand">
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
                onSelect={() => {
                  setCurrent(r.jobId);
                  setShowDetails(true);
                }}
                onOpen={(t) => open(r.jobId, t)}
                onAgain={mayRun ? () => void run(r.prompt) : undefined}
                onAddCase={(q, a) => void addCase({ question: q, answer: a, source: 'playground' })}
              />
            ))}
            <div ref={endRef} />
          </div>
          {/* composer */}
          <div className="flex flex-col gap-2 border-t border-line-subtle bg-surface p-3">
            {error && (
              <div role="alert" className="whitespace-pre-line rounded-md border-l-[3px] border-danger-fg bg-danger-bg px-3 py-2 text-[13px] text-danger-fg">
                {friendlyError(error)}
              </div>
            )}
            {isWorkflow && (
              <textarea value={payload} onChange={(e) => setPayload(e.target.value)} rows={3} placeholder='Input (JSON), e.g. {"question": "…"}' className="resize-y rounded-md border border-line bg-surface px-3 py-2 font-mono text-[12.5px] outline-none focus:border-brand focus:shadow-focus" />
            )}
            <div className={cn('flex items-end gap-2 rounded-xl border bg-surface px-2 py-1.5 transition-colors', mayRun ? 'border-line focus-within:border-brand focus-within:shadow-focus' : 'border-line bg-surface-sunken')}>
              <textarea
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    if (mayRun && !submitting) void run();
                  }
                }}
                rows={1}
                placeholder={mayRun ? `Message ${agent?.name ?? 'the agent'}…` : `Your account may not run ${agent?.name ?? 'this agent'}.`}
                disabled={!mayRun}
                className="max-h-40 min-h-[40px] flex-1 resize-none bg-transparent px-2 py-2 text-[14px] leading-relaxed outline-none disabled:cursor-not-allowed"
                style={{ fieldSizing: 'content' } as React.CSSProperties}
              />
              <Button size="icon" className="h-9 w-9 rounded-lg" aria-label="Send" title="Send (Enter)" onClick={() => void run()} disabled={!agent || submitting || !mayRun || (!prompt.trim() && !payload.trim())}>
                {submitting ? <RotateCcw size={15} className="animate-spin" /> : <Send size={15} />}
              </Button>
            </div>
            <div className="px-1 text-[11.5px] text-ink-subtle">Enter to send · Shift+Enter for a new line</div>
          </div>
        </div>

        {/* ---------------- how it answered (side pane, same height, scrolls on its own) */}
        {showDetails ? (
          <aside className="flex w-[380px] flex-none flex-col border-l border-line-subtle bg-surface">
            <div className="flex items-center gap-2 border-b border-line-subtle px-4 py-3">
              <Wrench size={15} className="text-ink-muted" />
              <span className="text-[13.5px] font-semibold text-ink-strong">How it answered</span>
              <span className="flex-1" />
              {current && (
                <Button size="xs" variant="quiet" onClick={() => open(current, 'trace')}>
                  Full trace
                </Button>
              )}
              <button type="button" aria-label="Hide details" title="Hide details" onClick={() => setShowDetails(false)} className="rounded-md p-1 text-ink-muted hover:bg-surface-hover hover:text-ink-strong">
                <PanelRightClose size={16} />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-auto p-4">
              {current ? (
                <TracePanel key={current} jobId={current} />
              ) : (
                <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
                  <span className="grid h-10 w-10 place-items-center rounded-full bg-surface-sunken text-ink-muted">
                    <Wrench size={17} />
                  </span>
                  <div className="text-[12.5px] text-ink-muted">Send a question, or select an answer, to see the steps and the tools behind it.</div>
                </div>
              )}
            </div>
          </aside>
        ) : (
          <button type="button" onClick={() => setShowDetails(true)} title="Show how it answered" className="flex w-10 flex-none flex-col items-center gap-2 border-l border-line-subtle bg-surface py-3 text-ink-muted hover:text-brand">
            <PanelRightOpen size={16} />
            <span className="text-[11.5px] font-medium [writing-mode:vertical-rl]">How it answered</span>
          </button>
        )}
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
function Exchange({ r, selected, onSelect, onOpen, onAgain, onAddCase }: { r: RunRef; selected: boolean; onSelect: () => void; onOpen: (tab?: string) => void; onAgain?: () => void; onAddCase: (question: string, answer: string | null) => void }) {
  const q = useRun(r.jobId);
  const d = q.data;
  const done = !!d && TERMINAL.has(d.job.status);
  const t = d ? toTrace(d) : null;
  const stop = (f: () => void) => (e: React.MouseEvent) => {
    e.stopPropagation();
    f();
  };
  const tool = 'inline-flex items-center gap-1 rounded-md px-1.5 py-1 font-medium text-ink-muted hover:bg-surface-hover hover:text-ink-strong';
  return (
    <div className="flex flex-col gap-3">
      {/* the question */}
      <div className="flex items-start justify-end gap-2.5">
        <div className="max-w-[78%] whitespace-pre-wrap rounded-2xl rounded-tr-md bg-brand px-4 py-2.5 text-[14px] leading-relaxed text-white shadow-sm">{r.prompt}</div>
        <Avatar who="user" />
      </div>
      {/* the answer */}
      <div className="flex items-start gap-2.5">
        <Avatar who="agent" />
        <div
          role="button"
          tabIndex={0}
          aria-pressed={selected}
          title="Show how it answered"
          onClick={onSelect}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onSelect();
            }
          }}
          className={cn('flex min-w-0 max-w-[85%] cursor-pointer flex-col gap-2.5 rounded-2xl rounded-tl-md border bg-surface px-4 py-3 shadow-sm transition-colors focus-visible:shadow-focus focus-visible:outline-none', selected ? 'border-brand' : 'border-line-subtle hover:border-line')}
        >
          {!d ? (
            <span className="text-[13px] text-ink-muted">Sending…</span>
          ) : !done ? (
            <span className="inline-flex items-center gap-2 text-[13px] text-ink-muted">
              <span className="flex gap-1">
                {[0, 1, 2].map((i) => (
                  <span key={i} className="h-1.5 w-1.5 animate-pulse rounded-full bg-brand" style={{ animationDelay: `${i * 0.2}s` }} />
                ))}
              </span>
              {d.job.status === 'waiting' ? 'Waiting for a worker…' : 'Thinking: planning and calling tools…'}
            </span>
          ) : d.job.status === 'failed' ? (
            <span className="whitespace-pre-line text-[13.5px] text-danger-fg">{friendlyError(d.job.error ?? 'The agent could not answer.').split('\nDetails:')[0]}</span>
          ) : (
            <Formatted text={d.job.result || '(no answer)'} />
          )}
          {done && t && (
            <div className="-mx-1.5 flex flex-wrap items-center gap-1 border-t border-line-subtle pt-2 text-[12px] text-ink-muted">
              <DsPill p={statusPill(t.statusLabel)} />
              <span className="px-1.5">{t.duration}</span>
              <span className="flex-1" />
              {d!.job.result && (
                <button
                  type="button"
                  className={tool}
                  onClick={stop(() => {
                    void navigator.clipboard?.writeText(d!.job.result ?? '');
                    toast.success('Answer copied');
                  })}
                >
                  <Copy size={12} /> Copy
                </button>
              )}
              {onAgain && (
                <button type="button" className={tool} onClick={stop(onAgain)}>
                  <RotateCcw size={12} /> Ask again
                </button>
              )}
              {d!.job.user_prompt && (
                <button type="button" className={tool} onClick={stop(() => onAddCase(d!.job.user_prompt!, d!.job.status === 'succeeded' ? (d!.job.result ?? null) : null))}>
                  Add to test set
                </button>
              )}
              <button type="button" className={tool} onClick={stop(() => onOpen())}>
                Details
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/** How the selected answer was made: the steps, tools and what they returned (content of the side pane). */
function TracePanel({ jobId }: { jobId: string }) {
  const [sel, setSel] = React.useState<string | null>(null);
  const d = useRun(jobId).data;
  if (!d) return <Skeleton className="h-64" />;
  const done = TERMINAL.has(d.job.status);
  const t = toTrace(d);
  const linked = d.job.trace_status === 'linked';
  const selected = t.spans.find((s) => s.id === (sel ?? t.defaultSpan));
  return (
    <div className="flex flex-col gap-3">
      {d.job.user_prompt && <div className="line-clamp-2 text-[12.5px] italic text-ink-muted">“{d.job.user_prompt}”</div>}
      {!done ? (
        <div className="text-[13px] text-ink-muted">The steps appear when the answer is ready.</div>
      ) : linked ? (
        <>
          <div className="grid grid-cols-3 gap-2">
            {[
              ['Model calls', d.trace.totals.model_calls],
              ['Tool calls', d.trace.totals.tool_calls],
              ['Tokens in', d.trace.totals.prompt_tokens.toLocaleString('en-GB')],
            ].map(([k, v]) => (
              <div key={String(k)} className="rounded-lg bg-surface-sunken px-2.5 py-2">
                <div className="text-[11px] text-ink-muted">{k}</div>
                <div className="text-[15px] font-semibold text-ink-strong">{v}</div>
              </div>
            ))}
          </div>
          {/* the steps as a timeline: model calls, tool calls, waiting */}
          <ol className="relative m-0 flex list-none flex-col p-0">
            {runSpans(t, selected?.id ?? null, setSel).map((s, i, all) => {
              const span = t.spans[i];
              const Icon = span?.kind === 'Tool' ? Wrench : span?.kind === 'Queue wait' ? Clock : Sparkles;
              const bad = span?.state === 'error' || !!span?.error;
              return (
                <li key={i} className="relative flex gap-2.5 pb-1">
                  {i < all.length - 1 && <span aria-hidden className="absolute left-[13px] top-7 h-[calc(100%-20px)] w-px bg-line" />}
                  <span className={cn('z-[1] grid h-7 w-7 flex-none place-items-center rounded-full border', bad ? 'border-danger-fg bg-danger-bg text-danger-fg' : span?.kind === 'Tool' ? 'border-info bg-info-bg text-info' : 'border-line bg-surface text-brand')}>
                    <Icon size={13} />
                  </span>
                  <button type="button" onClick={s.onClick} className={cn('flex min-w-0 flex-1 items-start gap-2 rounded-md px-2 py-1 text-left text-[12.5px] hover:bg-surface-hover', s.selected && 'bg-brand-tint')}>
                    <span className="min-w-0 flex-1">
                      <span className="ellipsis block font-semibold text-ink-strong">{s.n}</span>
                      <span className="ellipsis block text-[11px] text-ink-muted">{s.sub}</span>
                    </span>
                    <span className="whitespace-nowrap font-mono text-[11px] text-ink-muted">{s.d}</span>
                  </button>
                </li>
              );
            })}
          </ol>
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

