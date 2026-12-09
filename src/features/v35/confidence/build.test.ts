import { describe, expect, it, vi } from 'vitest';
import { agentFactoryInit, type AfTenantKey } from '@/v35/data/agentFactory';
import type { WfFeedbackRec, WfGrounding, WfRunRec } from '@/api/platformWf';
import {
  answersOf, assess, citationCoverage, confovLiveScreen, confovScreen, evidenceLiveScreen, evidenceScreen, feedbackLiveScreen, feedbackScreen, liveSummary, policiesScreen, runAssessment,
  type ConfCtx, type RunsLive,
} from './build';

const noop = () => {};
function ctx(t: AfTenantKey = 'sceai', can: ConfCtx['can'] = () => true, actor = 'sceai_admin'): ConfCtx {
  const af = agentFactoryInit();
  return { t, tn: { sceai: 'SCEAI', econ: 'Economic Affairs', sandbox: 'sandbox' }[t], D: af.tenants[t], actor, can, go: { evidence: vi.fn(), feedback: vi.fn(), agent: vi.fn(), trace: vi.fn(), session: vi.fn() } };
}

describe('answers and assessment', () => {
  it('assesses evidence like the prototype', () => {
    expect(assess({ type: 'Numeric', pr: [], g: 0.96 })).toEqual(['approved', 'Supported']);
    expect(assess({ type: 'Article', pr: [], g: 0.74 })).toEqual(['hold', 'Partly supported']);
    expect(assess({ type: 'Numeric', pr: ['x'], g: 0.9 })).toEqual(['rejected', 'Flagged']);
    expect(assess({ type: 'Refusal', pr: ['x'], g: null })).toEqual(['hold', 'Review']);
    expect(assess({ type: 'Failed', pr: [], g: null })).toEqual(['draft', 'No evidence needed']);
  });

  it('combines Ask AI answers and finished agent jobs the viewer may review', () => {
    const A = answersOf(ctx());
    expect(A.filter((a) => a.who === 'Ask AI')).toHaveLength(10);
    expect(A.some((a) => a.who !== 'Ask AI')).toBe(true);
    expect(A.some((a) => a.id === '93c7a1f2')).toBe(false); // running
    const failed = A.find((a) => a.id === '2f8b6e19')!;
    expect([failed.type, failed.g, failed.cit, failed.pr[0]]).toEqual(['Failed', null, '—', 'No answer: Indicator not found']);
    // without read on Composer Agent the Ask AI answers are hidden; without update/oversee only own jobs
    const own = answersOf(ctx('sceai', (p, _t, id) => p === 'agent:read' && id !== 'Composer Agent', 'sceai_analyst'));
    expect(own.every((a) => a.who !== 'Ask AI')).toBe(true);
    expect(own.length).toBeGreaterThan(0);
    expect(citationCoverage([{ g: 0.9, cit: '3 of 3' }, { g: 0.4, cit: '0 of 2' }, { g: null, cit: '—' }] as never)).toBe(60);
  });
});

describe('AI Confidence Hub overview', () => {
  it('shows stats, flagged answers, evidence by agent and the feedback trend', () => {
    const c = ctx();
    const m = confovScreen(c);
    expect(m.head.title).toBe('AI Confidence Hub');
    expect(m.sections[0].stats!.map((s) => s.k)).toEqual(['Grounded answers', 'Citation coverage', 'Flagged answers', 'Helpful', 'Reported incorrect']);
    expect(m.sections[0].stats![3].v).toBe('4');
    expect(m.sections[1].title).toBe('Answers that need attention');
    expect(m.sections[1].rows!.length).toBeLessThanOrEqual(5);
    m.sections[1].sacts![0].f();
    expect(c.go.evidence).toHaveBeenCalled();
    expect(m.sections[2].rows!.map((r) => r.cells[0].v)).toEqual(['sceai_indicators_agent', 'sceai_indicators_oxford', 'Article Agent', 'Composer Agent']);
    expect(m.sections[3].rows![6].cells.map((x) => x.v)).toEqual(['Today', '16', '2', '11.1%']);
  });

  it('derives evidence by agent for other tenants', () => {
    const m = confovScreen(ctx('econ'));
    expect(m.sections[2].rows!.map((r) => r.cells[0].v)).toEqual(['budget_variance_agent', 'policy_brief_agent']);
    expect(m.sections[3].rows![0].cells[0].v).toBe('This week');
  });
});

describe('live tenant: runs measured by the platform', () => {
  const now = Date.parse('2026-12-09T12:00:00Z');
  const g = (over: Partial<WfGrounding> = {}): WfGrounding => ({ figures: 2, found: 2, unsupported: [], indicators: 1, sourced: 1, unsourced: [], score: 1, coverage: 1, problems: [], assessment: 'supported', ...over });
  const run = (id: string, over: Partial<WfRunRec> = {}): WfRunRec => ({
    id, workflow_id: 'askai_workflow', workflow_name: 'ASK AI Orchestration Agent', version: 'v21', trigger: 'app', input: 'What is GDP?', status: 'succeeded', answer: 'GDP was 736.6 Bn QAR in 2025.',
    error: null, fallback_used: false, agent_jobs: 1, created_by: null, created_at: '2026-12-09T11:30:00Z', started_at: null, finished_at: null, meta: { source: 'askai' }, grounding: g(), ...over,
  });
  const runs = [
    run('a'),
    run('b', { grounding: g({ assessment: 'flagged', found: 1, score: 0.5, unsupported: ['25.3'], problems: ['Figures not in the source data: 25.3'] }), rating: 2 }),
    run('c', { grounding: g({ assessment: 'none', figures: 0, found: 0, indicators: 0, sourced: 0, score: null, coverage: null }), input: 'hi', rating: 5, created_at: '2026-12-08T09:00:00Z' }),
    run('d', { status: 'failed', error: 'a: boom', grounding: null, workflow_id: 'askai_combined', workflow_name: 'ASK AI Orchestration Agent · combined' }),
    run('e', { status: 'running', grounding: null }),
    run('f', { grounding: null }),
  ];
  const L = (over: Partial<RunsLive> = {}): RunsLive => ({ runs, loading: false, error: null, now, openRun: vi.fn(), ...over });

  it('assesses a run from its grounding record', () => {
    expect([runAssessment(runs[0]), runAssessment(runs[1]), runAssessment(runs[2]), runAssessment(runs[3]), runAssessment(runs[5])]).toEqual([
      ['approved', 'Supported'], ['rejected', 'Flagged'], ['draft', 'No evidence needed'], ['rejected', 'Failed'], ['draft', 'Not measured'],
    ]);
    const s = liveSummary(runs);
    expect([s.answers, s.measured, s.grounded, s.coverage, s.flagged.map((r) => r.id), s.useful, s.notUseful]).toEqual([5, 3, 0.5, 1, ['b', 'd'], 1, 1]);
  });

  it('lists the finished runs as answer evidence', () => {
    const l = L();
    const m = evidenceLiveScreen(ctx(), l, {}, noop);
    expect(m.sections[0].cols).toEqual(['Answer', 'Workflow', 'Figures found', 'Sources', 'Detected problems', 'Assessment', 'When']);
    expect(m.sections[0].rows!.map((r) => r.key)).toEqual(['lr:a', 'lr:b', 'lr:c', 'lr:d', 'lr:f']);
    const b = m.sections[0].rows![1];
    expect(b.cells[0]).toMatchObject({ v: 'What is GDP?', sub: 'Ask AI · rated 2 / 5' });
    expect([b.cells[2].v, b.cells[2].sub, b.cells[3].v, b.cells[4].v, b.cells[5].p, b.cells[6].v]).toEqual(['1 of 2', '50%', '1 of 1', 'Figures not in the source data: 25.3', ['rejected', 'Flagged'], '30 min ago']);
    expect(b.kv!.find((x) => x.k === 'Figures not in the source data')!.v).toBe('25.3');
    b.acts![0].f();
    expect(l.openRun).toHaveBeenCalledWith('askai_workflow', 'b');
    expect(m.filters!.count).toBe('5 of 5 answers');
    expect(evidenceLiveScreen(ctx(), l, { as: 'Flagged' }, noop).sections[0].rows!.map((r) => r.key)).toEqual(['lr:b']);
    expect(evidenceLiveScreen(ctx(), l, { wf: 'ASK AI Orchestration Agent · combined' }, noop).sections[0].rows!.map((r) => r.key)).toEqual(['lr:d']);
    expect(evidenceLiveScreen(ctx(), l, { q: 'hi' }, noop).sections[0].rows!.map((r) => r.key)).toEqual(['lr:c']);
    expect(evidenceLiveScreen(ctx(), L({ runs: [] }), {}, noop).sections[0].empty).toMatch(/^No finished runs in SCEAI yet/);
    expect(evidenceLiveScreen(ctx(), L({ runs: undefined, error: 'HTTP 503' }), {}, noop).sections[0].callout).toBe('Could not load the runs: HTTP 503');
  });

  it('builds the overview from the runs', () => {
    const c = ctx();
    const m = confovLiveScreen(c, L());
    expect(m.sections[0].stats!.map((s) => [s.k, s.v])).toEqual([['Grounded answers', '50%'], ['Sources on indicators', '100%'], ['Flagged answers', '2'], ['Useful', '1'], ['Not useful', '1']]);
    expect(m.sections[1].rows!.map((r) => r.key)).toEqual(['lr:b', 'lr:d']);
    m.sections[1].sacts![0].f();
    expect(c.go.evidence).toHaveBeenCalled();
    expect(m.sections[2].rows!.map((r) => r.cells.map((x) => x.v))).toEqual([['ASK AI Orchestration Agent', '4', '50%', '100%', '1'], ['ASK AI Orchestration Agent · combined', '1', '—', '—', '1']]);
    const trend = m.sections[3].rows!;
    expect(trend).toHaveLength(7);
    expect(trend[6].cells.map((x) => x.v)).toEqual(['Today', '0', '1', '100%']);
    expect(trend[5].cells.map((x) => x.v).slice(1)).toEqual(['1', '0', '0%']);
    expect(confovLiveScreen(c, L({ runs: undefined, loading: true })).sections[0].loading).toBe(true);
  });
});

describe('Answer Evidence', () => {
  it('filters answers and links sessions and traces', () => {
    const c = ctx();
    const all = evidenceScreen(c, {}, noop);
    expect(all.sections[0].cols).toEqual(['Answer', 'Answered by', 'Grounding', 'Citations', 'Detected problems', 'Assessment', 'When']);
    const m = evidenceScreen(c, { who: 'Ask AI', as: 'Flagged' }, noop);
    expect(m.sections[0].rows!.map((r) => r.key)).toEqual(['an:7f2187', 'an:7f213e', 'an:7f2132']);
    expect(m.filters!.chips).toHaveLength(2);
    const sess = evidenceScreen(c, { q: '7f21a9' }, noop).sections[0].rows![0];
    expect(sess.acts!.map((a) => a.l)).toEqual(['Open session', 'Open trace']);
    sess.acts![1].f();
    expect(c.go.trace).toHaveBeenCalledWith('w-8c21f0a3');
    sess.acts![0].f();
    expect(c.go.session).toHaveBeenCalledWith('7f21a9');
  });
});

describe('Feedback', () => {
  it('shows open negative feedback by default', () => {
    const c = ctx();
    const m = feedbackScreen(c, {}, noop);
    expect(m.sections[0].stats).toHaveLength(5);
    expect(m.sections[1].cols).toEqual(['Message', 'Question', 'Answer type', 'Reason', 'User comment', 'Status', 'When']);
    expect(m.sections[1].rows).toHaveLength(6);
    expect(m.filters!.count).toBe('6 of 7 negative feedback items');
    expect(feedbackScreen(c, { st: 'Any status', lg: 'Arabic' }, noop).sections[1].rows!.map((r) => r.key)).toEqual(['fb:7f20f2', 'fb:7f2081']);
    m.sections[1].rows![0].onClick!();
    expect(c.go.session).toHaveBeenCalledWith('7f2187');
  });

  it('is empty for tenants without feedback', () => {
    expect(feedbackScreen(ctx('econ'), {}, noop).sections[0].empty).toBe('No feedback in Economic Affairs. Nothing has been added yet.');
  });

  it('lists a live tenant’s ratings with their runs', () => {
    const now = Date.parse('2026-12-09T12:00:00Z');
    const fb = (id: string, rating: number, extra: Partial<WfFeedbackRec> = {}): WfFeedbackRec => ({
      id, run_id: 'run-' + id, rating, comment: null, source: 'askai', message_id: 'm-' + id, created_at: '2026-12-09T11:30:00Z',
      workflow_id: 'askai_workflow', workflow_name: 'ASK AI Orchestration Agent', version: 'v21', input: 'What is GDP?', question: null, answer: 'GDP was…',
      run_status: 'succeeded', meta: { source: 'askai', session_id: 's-1', message_id: 'm-' + id }, ...extra,
    });
    const openRun = vi.fn();
    const L = { items: [fb('a', 2, { comment: 'Wrong period', question: 'What is GDP in 2025?' }), fb('b', 5, { workflow_id: 'askai_combined', workflow_name: 'ASK AI Orchestration Agent · combined' }), fb('c', 3)], loading: false, error: null, now, openRun };
    const c = ctx();
    const m = feedbackLiveScreen(c, L, {}, noop);
    expect(m.sections).toHaveLength(1);
    expect(m.sections[0].note).toMatch(/^3 ratings, 1 not useful \(1–2\), 1 useful \(4–5\), average 3\.3 \/ 5\./);
    expect(m.sections[0].cols).toEqual(['Rating', 'Question', 'User comment', 'Workflow', 'Source', 'When']);
    expect(m.filters!.count).toBe('3 of 3 ratings');
    const r = m.sections[0].rows![0];
    expect(r.cells[0].p).toEqual(['rejected', '2 / 5 · Not useful']);
    expect(r.cells[1].sub).toBe('Rewritten: What is GDP in 2025?');
    expect(r.cells[2].v).toBe('Wrong period');
    expect(r.cells[3]).toMatchObject({ v: 'ASK AI Orchestration Agent', sub: 'v21' });
    expect(r.cells[5].v).toBe('30 min ago');
    expect(r.kv!.map((x) => x.k)).toContain('Answer');
    r.acts![0].f();
    expect(openRun).toHaveBeenCalledWith('askai_workflow', 'run-a');
    expect(feedbackLiveScreen(c, L, { rt: 'Useful (4–5)' }, noop).sections[0].rows!.map((x) => x.key)).toEqual(['fb:b']);
    expect(feedbackLiveScreen(c, L, { wf: 'ASK AI Orchestration Agent · combined' }, noop).sections[0].rows!.map((x) => x.key)).toEqual(['fb:b']);
    expect(feedbackLiveScreen(c, L, { q: 'wrong' }, noop).sections[0].rows!.map((x) => x.key)).toEqual(['fb:a']);
    expect(feedbackLiveScreen(c, { ...L, items: [] }, {}, noop).sections[0].empty).toMatch(/^No feedback in SCEAI yet/);
    expect(feedbackLiveScreen(c, { ...L, items: undefined, loading: true }, {}, noop).sections[0].loading).toBe(true);
    expect(feedbackLiveScreen(c, { ...L, items: undefined, error: 'HTTP 503' }, {}, noop).sections[0].callout).toBe('Could not load the feedback: HTTP 503');
  });
});

describe('Policy Library', () => {
  it('lists the policies, offers Create to editors, and keeps the platform guardrails', () => {
    const m = policiesScreen('SCEAI', false);
    expect(m.sections[0].empty).toBe('No policies in SCEAI. Create one to offer it in agent prompts.');
    expect(m.head.add).toBeUndefined();
    const p = { id: 'no-speculation', name: 'No speculation', category: 'Safety' as const, text: 'Never invent figures.', status: 'Draft' as const, by: 'me', updated: Date.now() };
    const noop = () => {};
    const e = policiesScreen('SCEAI', false, [p], { create: noop, edit: noop, toggle: noop, remove: noop });
    expect(e.head.add?.l).toBe('Create policy');
    expect(e.sections[0].rows![0].cells[2].p).toEqual(['draft', 'Draft']);
    expect(e.sections[0].rows![0].acts!.map((a) => a.l)).toEqual(['Edit', 'Activate', 'Delete']);
    expect(m.sections[1].rows!.map((r) => r.cells[0].v)).toEqual(['Prompt injection', 'Jailbreak', 'Grounding required', 'Numeric verifier', 'Data-leak guard']);
    expect(policiesScreen('Default', true).sections[0].empty).toMatch(/system tenant/);
  });
});
