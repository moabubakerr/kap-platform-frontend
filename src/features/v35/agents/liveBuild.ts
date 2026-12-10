/**
 * Agents hub screens for the live tenant (sandbox): KAP agents. Same layout as
 * the design's screens, but what KAP has is shown and edited directly (one
 * configuration per agent), and what it does not have is said plainly.
 * Pure: context in, sections out. `build.ts` calls these when `c.live` is set.
 */
import * as React from 'react';
import { Bot, CheckCircle2, Database, MessagesSquare, Timer, Wrench, XCircle, Zap } from 'lucide-react';
import { act, fr } from '@/engine/build';
import type { Action, CardItem, Filters, ScreenModel, Section, Stat } from '@/engine/types';
import { AgentOverview, Blocks, IdentityCard, LimitsGrid, QuestionFeed, ToolChips, type Btn, type FeedQ } from './LiveAgentParts';
import { wfUsing, type Agent } from '@/v35/data/agentFactory';
import type { AgentsCtx, ListFilters } from './build';
import { fmtSecs, JOB_ST, KAP_LIMITS, kapOf, relTime, TYPE_L, TYPE_SHORT, type KapEdit, type KapJob, type LiveOpts, type LiveTest } from './fromKap';
import { stP } from './logic';
import { friendlyError } from '@/lib/friendlyError';
import { searchWarnings, type CollSearchInfo, type EntityIdChoice } from './searchBlock';

export interface AgentsLiveCtx {
  opts: LiveOpts;
  tests: Record<string, LiveTest>;
  /** first load from KAP in progress */
  loading: boolean;
  now: number;
  /** search entity id setting per KAP agent id (this browser only) */
  choice: (kapId: string) => EntityIdChoice;
  a: {
    edit: (a: Agent, what: KapEdit) => void;
    /** save the system prompt from the Instructions page ('' = saved, else the error) */
    savePrompt: (a: Agent, v: Record<string, any>) => Promise<string> | string;
    /** change the search entity id setting */
    searchSetting: (a: Agent) => void;
    remove: (a: Agent) => void;
    test: (a: Agent) => void;
  };
}

export const SESSION_VERSIONS =
  'Session only. KAP keeps one configuration per agent and no version history: v1 stands for the configuration in KAP. Drafts, publishing and roll-back here stay in this browser session and are not sent to KAP. Change the live configuration on the Configuration tab.';
export const SESSION_EVAL =
  'Session only. KAP has no evaluation or evaluation gate. Evaluation runs here are simulated in this browser session; they do not change KAP and do not block changes. To run the agent for real, use the Testing tab.';

const canUpd = (c: AgentsCtx, a: string) => c.can('agent:update', 'agent', a);
const canDel = (c: AgentsCtx, a: string) => c.can('agent:delete', 'agent', a) || canUpd(c, a);
const canExec = (c: AgentsCtx, a: string) => c.can('agent:execute', 'agent', a) || canUpd(c, a);
const jobDur = (j: KapJob, now: number) => (j.running_at ? fmtSecs(Math.max(0, ((j.finished_at ? Date.parse(j.finished_at) : now) - Date.parse(j.running_at)) / 1000)) : '—');
const jobQ = (j: KapJob) => j.user_prompt || (j.payload ? JSON.stringify(j.payload).slice(0, 120) : '(no request)');

export const LIVE_STATUS: ['approved', string] = ['approved', 'Active in KAP'];

// ================================================================ list
export function liveAgentsScreen(c: AgentsCtx, F: ListFilters, setF: (f: ListFilters) => void): ScreenModel {
  const L = c.live!;
  const all = c.D.agents.filter((a) => c.can('agent:read', 'agent', a.id));
  const ty = F.ty || 'Any type';
  const rows = all.filter((a) => (!F.q || (a.id + ' ' + a.purpose).toLowerCase().includes(F.q.toLowerCase())) && (ty === 'Any type' || TYPE_SHORT[kapOf(a)?.agent.type ?? ''] === ty));
  const filters: Filters = {
    q: F.q ?? '',
    qLabel: 'Search',
    qPlaceholder: 'Agent name or purpose',
    setQ: (q) => setF({ ...F, q }),
    main: [{ label: 'Type', value: ty, options: ['Any type', TYPE_SHORT.workflow, TYPE_SHORT.planner_and_executor], onChange: (v) => setF({ ...F, ty: v }) }],
    chips: ty !== 'Any type' ? [{ l: ty, x: () => setF({ ...F, ty: 'Any type' }) }] : [],
    clear: () => setF({}),
    count: rows.length + ' of ' + all.length + ' agents',
  };
  const asked = all.reduce((n, a) => n + (a.m[0] || 0), 0);
  const toolSet = new Set(all.flatMap((a) => kapOf(a)?.agent.allowed_tools ?? []));
  const collSet = new Set(all.flatMap((a) => kapOf(a)?.agent.collections ?? []));
  const assistants = all.filter((a) => kapOf(a)?.agent.type === 'planner_and_executor').length;
  return {
    head: {
      title: 'Agents',
      icon: Bot,
      acts: [act('Evaluations', c.go.evalsets)],
      add: c.can('agent:create', 'agent', '*') ? act('Create agent', c.a.create, 'primary') : undefined,
      stats: all.length
        ? [
            { k: 'Agents', v: String(all.length), c: 'var(--brand)', icon: Bot, sub: `${assistants} ${TYPE_SHORT.planner_and_executor.toLowerCase()} · ${all.length - assistants} ${TYPE_SHORT.workflow.toLowerCase()}` },
            { k: 'Questions · 7 days', v: String(asked), c: 'var(--info)', icon: MessagesSquare },
            { k: 'Collections used', v: String(collSet.size), c: 'var(--success)', icon: Database },
            { k: 'Tools used', v: String(toolSet.size), c: 'var(--warning)', icon: Wrench },
          ]
        : undefined,
    },
    filters,
    sections: [
      {
        empty: L.loading ? 'Loading agents…' : 'No agents yet. Create one to answer questions from your collections.',
        cards: rows.map((a) => {
          const k = kapOf(a)!;
          const last = k.jobs[0];
          const tools = k.agent.allowed_tools.length;
          const assistant = k.agent.type === 'planner_and_executor';
          return {
            key: 'a:' + a.id,
            title: a.id,
            sub: a.purpose || 'No description',
            tag: TYPE_SHORT[k.agent.type] ?? k.agent.type,
            icon: assistant ? Bot : Zap,
            accent: assistant ? 'var(--brand)' : 'var(--info)',
            figures: [
              { k: 'Questions · 7 d', v: String(a.m[0] || 0) },
              { k: 'Answered', v: a.m[0] && a.m[1] ? `${a.m[1]}%` : '—' },
              { k: 'Tools', v: String(tools) },
            ],
            chips: k.agent.collections,
            facts: [
              { k: 'Model', v: k.agent.model_ref },
              { k: 'Tools', v: tools ? `${tools} · ${k.agent.allowed_tools.slice(0, 2).join(', ')}${tools > 2 ? ' …' : ''}` : 'None' },
              { k: 'Last 7 days', v: a.m[0] ? `${a.m[0]} questions${a.m[1] ? ` · ${a.m[1]}% answered` : ''}` : 'Not used yet' },
            ],
            status: last ? ([stP(JOB_ST[last.status])[0], `Last run ${relTime(last.created_at, L.now)}`] as CardItem['status']) : undefined,
            acts: [act('Try', () => c.go.playground(k.agent.name), 'primary')],
            onClick: () => c.go.agent(a.id),
          };
        }),
      },
    ],
  };
}

/** KAP tools that look up business entities. */
export const ENTITY_TOOLS = ['entity_get', 'related_entities'];

/** The business entities a live agent works with: entity types its collections extract (with the collections), and its entity tools. */
export function agentEntities(colls: string[], tools: string[], info: Record<string, CollSearchInfo>): { types: { type: string; collections: string[] }[]; tools: string[] } {
  const types: { type: string; collections: string[] }[] = [];
  for (const c of colls) {
    const t = info[c]?.entity;
    if (!t) continue;
    const e = types.find((x) => x.type === t);
    if (e) e.collections.push(c);
    else types.push({ type: t, collections: [c] });
  }
  return { types, tools: ENTITY_TOOLS.filter((t) => tools.includes(t)) };
}

// ================================================================ agent tabs
/** Sections of a live agent's tab, or null to use the session builders (evaluation, versions). */
export function liveAgentSections(c: AgentsCtx, a: Agent, tab: string, setTab: (v: string) => void): Section[] | null {
  const L = c.live!;
  const k = kapOf(a);
  if (!k) return [{ callout: 'This agent is not in KAP.' }];
  const K = k.agent;
  const upd = canUpd(c, a.id);
  const ed = (what: KapEdit, l = 'Edit'): Action[] => (upd ? [act(l, () => L.a.edit(a, what))] : []);
  const info = L.opts.search ?? {};
  const choice = L.choice(K.id);
  const warn: Section[] = searchWarnings(K.allowed_tools || [], K.collections || [], info, choice).map((w) => ({ callout: w }));

  if (tab === 'overview') {
    const ws = wfUsing(c.D, a.id);
    return [
      ...warn,
      // how it is doing, at a glance
      { stats: agentStats(a, k.jobs) },
      // what it is and uses, beside its latest questions
      {
        custom: React.createElement(AgentOverview, {
          kind: TYPE_L[K.type] ?? K.type,
          assistant: K.type === 'planner_and_executor',
          model: K.model_ref,
          collections: K.collections,
          tools: K.allowed_tools,
          entities: agentEntities(K.collections || [], K.allowed_tools || [], info),
          workflows: ws.map((w) => ({ n: w.n, open: () => c.go.workflow(w.id, 'designer') })),
          changed: relTime(K.updated_at, L.now),
          openCollection: (n: string) => c.go.collection(n),
          edit: upd ? { l: 'Edit', f: () => setTab('config') } : undefined,
          questions: feedOf(c, k.jobs.slice(0, 6)),
          all: { l: 'All activity', f: () => setTab('activity') },
          tryIt: canExec(c, a.id) ? { l: 'Try in Playground', f: () => c.go.playground(K.name) } : undefined,
        }),
      },
    ];
  }

  if (tab === 'config') {
    const cfg = K.config || {};
    const btn = (what: KapEdit, l: string): Btn | undefined => (upd ? { l, f: () => L.a.edit(a, what) } : undefined);
    return [
      ...warn,
      {
        title: 'Identity',
        sacts: canDel(c, a.id) ? [act('Delete agent', () => L.a.remove(a))] : [],
        custom: React.createElement(IdentityCard, {
          name: K.name,
          purpose: K.description || '',
          kind: TYPE_L[K.type] ?? K.type,
          assistant: K.type === 'planner_and_executor',
          rename: btn('name', 'Rename'),
          editPurpose: btn('description', 'Edit'),
        }),
      },
      {
        title: 'Instructions, model and knowledge',
        custom: React.createElement(Blocks, {
          items: [
            { icon: 'instructions', label: 'Instructions', value: K.system_prompt_is_set ? 'Written' : 'Not written yet', ok: K.system_prompt_is_set, hint: 'Saving new instructions replaces the old ones.', act: btn('system_prompt', K.system_prompt_is_set ? 'Rewrite' : 'Write') },
            { icon: 'model', label: 'Model', value: K.model_ref, act: btn('model_ref', 'Change') },
            {
              icon: 'knowledge',
              label: 'Knowledge',
              value: K.collections.length ? `${K.collections.length} ${K.collections.length === 1 ? 'collection' : 'collections'}` : 'No collections',
              hint: K.collections.length ? undefined : 'The agent can still use tools.',
              chips: K.collections.map((n) => ({ n, open: () => c.go.collection(n), ok: info[n]?.kind === 'document' ? info[n].ok : null })),
              act: btn('collections', 'Edit'),
            },
          ],
        }),
      },
      ...(K.type === 'workflow'
        ? [
            {
              form: true,
              title: 'Input and output',
              sacts: ed('io'),
              rows: [
                fr('Input format', cfg.input_schema_ref || 'Free text'),
                fr('Answer format', cfg.output_schema_ref || 'Free text'),
                fr('Request template', cfg.user_prompt || '—'),
              ],
            } as Section,
          ]
        : []),
      {
        title: 'Tools',
        badge: String(K.allowed_tools.length),
        sacts: ed('allowed_tools'),
        custom: React.createElement(ToolChips, { tools: K.allowed_tools, empty: 'No tools.' }),
      },
      {
        title: 'Limits',
        sacts: ed('limits'),
        custom: React.createElement(LimitsGrid, { items: KAP_LIMITS.map(([key, l]) => ({ l, v: K[key] != null ? String(K[key]) : null })) }),
      },
    ];
  }

  if (tab === 'activity') {
    return [
      { stats: agentStats(a, k.jobs) },
      {
        title: 'Questions',
        badge: String(k.jobs.length),
        sacts: [...(canExec(c, a.id) ? [act('Ask a question', () => c.go.playground(K.name), 'primary')] : []), act('Open Monitoring', c.go.monitoring, 'ghost')],
        custom: React.createElement(QuestionFeed, { questions: feedOf(c, k.jobs), filter: true, tryIt: canExec(c, a.id) ? { l: 'Try in Playground', f: () => c.go.playground(K.name) } : undefined }),
      },
    ];
  }
  return null;
}

function agentStats(a: Agent, jobs: KapJob[]): Stat[] {
  const fails = jobs.filter((j) => j.status === 'failed').length;
  return [
    { k: 'Questions · 7 days', v: String(a.m[0]), c: 'var(--brand)', icon: MessagesSquare },
    { k: 'Answered', v: a.m[1] ? a.m[1] + '%' : '—', c: 'var(--success)', icon: CheckCircle2 },
    { k: 'Answer time (p95)', v: a.m[2] || '—', c: 'var(--info)', icon: Timer },
    { k: 'Failed recently', v: String(fails), c: fails ? 'var(--danger)' : 'var(--neutral-500)', icon: XCircle },
  ];
}

/** KAP jobs as entries of the question feed. */
export function feedOf(c: AgentsCtx, jobs: KapJob[]): FeedQ[] {
  const now = c.live!.now;
  return jobs.map((j) => ({
    id: j.id,
    q: jobQ(j),
    st: j.status === 'failed' ? 'bad' : j.status === 'succeeded' ? 'ok' : 'busy',
    err: j.error ? friendlyError(j.error).split('\nDetails:')[0] : undefined,
    when: relTime(j.created_at, now),
    took: jobDur(j, now),
    open: () => c.go.run(j.id),
  }));
}
