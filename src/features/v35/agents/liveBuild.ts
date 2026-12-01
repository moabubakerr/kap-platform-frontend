/**
 * Agents hub screens for the live tenant (sandbox): KAP agents. Same layout as
 * the design's screens, but what KAP has is shown and edited directly (one
 * configuration per agent), and what it does not have is said plainly.
 * Pure: context in, sections out. `build.ts` calls these when `c.live` is set.
 */
import { Bot, Database, MessagesSquare, Wrench, Zap } from 'lucide-react';
import { act, cell, fr } from '@/engine/build';
import type { Action, CardItem, Filters, Row, ScreenModel, Section } from '@/engine/types';
import { wfUsing, type Agent } from '@/v35/data/agentFactory';
import type { AgentsCtx, ListFilters } from './build';
import { fmtSecs, JOB_ST, KAP_LIMITS, kapOf, relTime, TYPE_L, TYPE_SHORT, type KapEdit, type KapJob, type LiveOpts, type LiveTest } from './fromKap';
import { stP } from './logic';
import { friendlyError } from '@/lib/friendlyError';
import { ENTITY_MODE_L, needsSearch, searchWarnings, type EntityIdChoice } from './searchBlock';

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

const row = (key: string, cells: Row['cells'], acts: Action[] = []): Row => ({ key, cells, acts });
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
    const fails = k.jobs.filter((j) => j.status === 'failed').length;
    return [
      ...warn,
      // how it is doing, at a glance
      {
        stats: [
          { k: 'Questions · 7 days', v: String(a.m[0]), c: 'var(--brand)' },
          { k: 'Answered', v: a.m[1] ? a.m[1] + '%' : '—', c: 'var(--success)' },
          { k: 'Answer time (p95)', v: a.m[2] || '—', c: 'var(--info)' },
          { k: 'Failed recently', v: String(fails), c: fails ? 'var(--danger)' : 'var(--neutral-500)' },
        ],
      },
      // what it is and what it uses
      {
        form: true,
        title: 'About',
        sacts: upd ? [act('Edit', () => setTab('config'))] : [],
        rows: [
          fr('Kind', TYPE_L[K.type] ?? K.type),
          fr('Model', K.model_ref),
          fr('Knowledge', K.collections.join(', ') || 'No collections', '', K.collections.length ? [act('Open', () => c.go.collection(K.collections[0]))] : []),
          fr('Tools', K.allowed_tools.length ? K.allowed_tools.join(', ') : 'None'),
          ...(ws.length ? [fr('Used in workflows', ws.map((w) => w.n).join(', '), '', [act('Open', () => c.go.workflow(ws[0].id, 'designer'))])] : []),
          fr('Last changed', relTime(K.updated_at, L.now)),
        ],
      },
      { ...jobsSec(c, a, 'Latest questions'), rows: jobsSec(c, a, '').rows!.slice(0, 5), sacts: [act('All activity', () => setTab('activity'))] },
    ];
  }

  if (tab === 'config') {
    const lim = (key: (typeof KAP_LIMITS)[number][0]) => (K[key] != null ? String(K[key]) : 'Default');
    const cfg = K.config || {};
    const search = needsSearch(K.allowed_tools || [], K.collections || [], info);
    return [
      ...warn,
      {
        form: true,
        title: 'Identity',
        sacts: canDel(c, a.id) ? [act('Delete agent', () => L.a.remove(a))] : [],
        rows: [fr('Name', K.name, '', ed('name', 'Rename')), fr('Purpose', K.description || '—', '', ed('description')), fr('Kind', TYPE_L[K.type] ?? K.type)],
      },
      {
        form: true,
        title: 'Instructions and model',
        rows: [
          fr('Instructions', K.system_prompt_is_set ? 'Written' : 'Not written yet', 'Saving new instructions replaces the old ones', ed('system_prompt', K.system_prompt_is_set ? 'Rewrite' : 'Write')),
          fr('Model', K.model_ref, '', ed('model_ref', 'Change')),
          ...(search
            ? [
                fr('How it searches documents', 'In the instructions, for ' + K.collections.filter((n) => info[n]?.kind !== 'indicators').join(', '), '', ed('system_prompt', 'Rewrite')),
                fr('Search filter (advanced)', choice.mode === 'fixed' ? choice.value || '(empty)' : ENTITY_MODE_L.group, '', upd ? [act('Change', () => L.a.searchSetting(a))] : []),
              ]
            : []),
        ],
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
        form: true,
        title: 'Limits',
        sacts: ed('limits'),
        rows: KAP_LIMITS.map(([key, l]) => fr(l, lim(key))),
      },
      // knowledge and tools: what the agent can use
      {
        title: 'Knowledge',
        sacts: ed('collections'),
        empty: 'No collections. The agent can still use tools.',
        cols: ['Collection', 'Content', 'Ready for search'],
        mode: 'inline',
        rows: K.collections.map((n) => {
          const i = info[n];
          const doc = i?.kind === 'document';
          return {
            ...row('kc:' + n, [cell(n), cell(!i ? '—' : doc ? 'Documents' : 'Indicators'), doc ? cell('', { p: i.ok ? ['approved', 'Ready'] : ['review', 'Not yet'], sub: i.ok ? '' : i.missing.join('; ') }) : cell('—')]),
            onClick: () => c.go.collection(n),
          };
        }),
      },
      {
        title: 'Tools',
        sacts: ed('allowed_tools'),
        empty: 'No tools.',
        cols: ['Tool'],
        mode: 'inline',
        rows: K.allowed_tools.map((n) => row('kt:' + n, [cell(n)])),
      },
    ];
  }

  if (tab === 'activity') {
    const fails = k.jobs.filter((j) => j.status === 'failed');
    return [
      {
        stats: [
          { k: 'Questions · 7 days', v: String(a.m[0]), c: 'var(--brand)' },
          { k: 'Answered', v: a.m[1] ? a.m[1] + '%' : '—', c: 'var(--success)' },
          { k: 'Answer time (p95)', v: a.m[2] || '—', c: 'var(--info)' },
          { k: 'Failed recently', v: String(fails.length), c: fails.length ? 'var(--danger)' : 'var(--neutral-500)' },
        ],
      },
      { ...jobsSec(c, a, 'Questions'), sacts: [...(canExec(c, a.id) ? [act('Ask a question', () => c.go.playground(K.name), 'primary')] : []), act('Open Monitoring', c.go.monitoring, 'ghost')] },
    ];
  }
  return null;
}

function jobsSec(c: AgentsCtx, a: Agent, title: string): Section {
  const L = c.live!;
  const k = kapOf(a)!;
  return {
    title,
    empty: 'No questions yet. Try the agent in the Playground.',
    cols: ['Question', 'Result', 'When', 'Took'],
    mode: 'inline',
    rows: k.jobs.map((j) => ({
      ...row('rj:' + j.id, [cell(jobQ(j), { sub: j.error ? friendlyError(j.error).split('\nDetails:')[0] : '' }), cell('', { p: stP(JOB_ST[j.status]) }), cell(relTime(j.created_at, L.now)), cell(jobDur(j, L.now))]),
      onClick: () => c.go.run(j.id),
    })),
  };
}
