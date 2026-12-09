import { describe, expect, it, vi } from 'vitest';
import type { WfRunRec, WfRunStep } from '@/api/platformWf';
import { PgApiError } from '@/api/platformPg';
import { docOf, fromDoc, metricsOf, pathOf, runToSim, startError, toWfRun } from './wfLive';
import { wfRunScreen, type WfRunCtx } from './wfRunBuild';

const NOW = Date.parse('2026-11-26T12:00:00Z');

function step(node_id: string, kind: string, status: WfRunStep['status'], seq: number | null, over: Partial<WfRunStep> = {}): WfRunStep {
  return { node_id, kind, label: node_id, status, seq, input: null, output: null, note: null, chosen: null, job_id: null, attempts: 0, started_at: null, finished_at: null, ...over };
}

function run(over: Partial<WfRunRec> = {}): WfRunRec {
  return {
    id: 'r1', workflow_id: 'wf', workflow_name: 'WF', version: 'v1', trigger: 'test', input: 'Q?', status: 'succeeded', answer: 'A', error: null, fallback_used: false, agent_jobs: 1,
    created_by: 'me', created_at: '2026-11-26T11:59:00Z', started_at: '2026-11-26T11:59:00Z', finished_at: '2026-11-26T11:59:04Z', ...over,
  };
}

describe('mapping platform runs', () => {
  it('orders the path by run order and marks failures', () => {
    const p = pathOf([
      { node_id: 'out', status: 'done', seq: 3 },
      { node_id: 'in', status: 'done', seq: 0 },
      { node_id: 'doc', status: 'skipped', seq: null },
      { node_id: 'a', status: 'failed', seq: 1 },
      { node_id: 'fb', status: 'done', seq: 2 },
    ]);
    expect(Object.entries(p)).toEqual([['in', 'ok'], ['a', 'bad'], ['fb', 'ok'], ['out', 'ok'], ['doc', 'skip']]);
  });

  it('turns a run into the designer’s test overlay', () => {
    const r = run({
      status: 'running',
      answer: null,
      finished_at: null,
      steps: [step('in', 'entry', 'done', 0), step('a', 'agent', 'done', 1, { output: 'Inflation 4.17%', note: 'KAP job 1234 answered' }), step('b', 'agent', 'running', 2), step('out', 'output', 'pending', null)],
    });
    const s = runToSim(r);
    expect(s.running).toBe(true);
    expect(s.stepI).toBe(2);
    expect(s.steps.map((x) => [x[0], x[2], x[4]])).toEqual([['in', 'Succeeded', 'in'], ['a', 'Succeeded', 'a'], ['b', 'Running', 'b']]);
    expect(s.steps[1][3]).toBe('KAP job 1234 answered · Inflation 4.17%');
    expect(Object.keys(s.path)).toEqual(['in', 'a', 'b', 'out']);
    expect(runToSim(run({ fallback_used: true, steps: [] })).st).toBe('Succeeded with fallback');
  });

  it('lists runs and computes metrics', () => {
    const w = toWfRun(run({ path: [['in', 'done', 0], ['a', 'failed', 1]], status: 'failed', error: 'boom', created_by: null }), NOW);
    expect(w).toMatchObject({ id: 'r1', wf: 'wf', st: 'Failed', caller: 'Test', reason: 'boom', dur: '4.0 s', at: '1 min ago', path: { in: 'ok', a: 'bad' } });
    expect(toWfRun(run({ status: 'waiting' }), NOW).st).toBe('Waiting for review');
    const m = metricsOf([run(), run({ id: 'r2', status: 'failed' }), run({ id: 'r3', fallback_used: true }), run({ id: 'old', created_at: '2026-10-01T00:00:00Z' })], NOW);
    expect(m).toEqual([3, 67, '4.0 s', '50%', 0]);
  });

  it('round-trips the workflow document', () => {
    const rec = { id: 'wf', doc: { n: 'WF', purpose: 'p', entry: 'Chat', evSets: [], dis: null, thr: {}, vers: [{ v: 'v1', st: 'Draft', at: 'now', by: 'me', note: '', cfg: null }] }, last_run: null, created_at: '', updated_at: '' };
    const w = fromDoc(rec, [], NOW);
    expect(w.id).toBe('wf');
    expect(w.m).toEqual([0, 0, '—', '—', 0]);
    expect(docOf(w)).toEqual(rec.doc);
  });

  it('explains a refused run', () => {
    expect(startError(new PgApiError(422, 'workflow_invalid', 'The workflow cannot run: x', { problems: ['ghost: no such agent in KAP.', 'Set the condition for the path r → a.'] }))).toBe(
      'The workflow cannot run: ghost: no such agent in KAP. Set the condition for the path r → a.',
    );
    expect(startError(new PgApiError(409, 'disabled', 'The workflow is disabled: x.'))).toBe('The workflow is disabled: x.');
  });
});

describe('run page', () => {
  const ctx = (r: WfRunRec | undefined, over: Partial<WfRunCtx> = {}): WfRunCtx => ({
    run: r, loading: false, error: null, missing: false, now: NOW, canExec: true,
    go: { workflow: vi.fn(), trace: vi.fn(), replay: vi.fn() }, a: { approve: vi.fn(), reject: vi.fn(), cancel: vi.fn() }, ...over,
  });

  it('shows steps in run order, the steps not run, and a waiting review', () => {
    const r = run({
      status: 'waiting',
      answer: null,
      finished_at: null,
      steps: [
        step('h', 'review', 'waiting', 2, { input: 'Draft 4.17%', note: 'Waiting for a reviewer' }),
        step('in', 'entry', 'done', 0),
        step('a', 'agent', 'done', 1, { job_id: 'job-1', input: 'Q?', output: 'Draft 4.17%' }),
        step('doc', 'agent', 'skipped', null),
      ],
    });
    const c = ctx(r);
    const m = wfRunScreen(c, 'WF · run');
    expect(m.head.status).toEqual(['hold', 'Waiting for review']);
    expect(m.head.acts!.map((x) => x.l)).toEqual(['Show in run history', 'Cancel run']);
    expect(m.sections[0].title).toBe('Waiting for a person · h');
    expect(m.sections[0].sacts!.map((x) => x.l)).toEqual(['Approve', 'Reject']);
    const steps = m.sections.find((s) => s.title === 'Steps')!;
    expect(steps.rows!.map((x) => x.key)).toEqual(['st:in', 'st:a', 'st:h']);
    const a = steps.rows![1];
    expect(a.kv!.map((k) => k.k)).toEqual(['Status', 'Prompt sent to the agent', 'Output', 'KAP job']);
    a.acts![0].f();
    expect(c.go.trace).toHaveBeenCalledWith('job-1');
    expect(m.sections.find((s) => s.title === 'Not run')!.rows!.map((x) => x.key)).toEqual(['st:doc']);
  });

  it('shows the grounding measured when the run ended', () => {
    const grounding = { figures: 4, found: 3, unsupported: ['25.3'], indicators: 1, sourced: 1, unsourced: [], score: 0.75, coverage: 1, problems: ['Figures not in the source data: 25.3'], assessment: 'flagged' as const };
    const rows = wfRunScreen(ctx(run({ steps: [], grounding })), 'x').sections.find((s) => s.title === 'Run')!.rows!;
    const g = rows.find((x) => x.cells[0].v === 'Grounding')!;
    expect(g.cells[1].v).toBe('Flagged · 3 of 4 figures in the source data · 1 of 1 indicators with a source');
    expect(g.cells[1].sub).toBe('Figures not in the source data: 25.3');
    expect(wfRunScreen(ctx(run({ steps: [] })), 'x').sections.find((s) => s.title === 'Run')!.rows!.some((x) => x.cells[0].v === 'Grounding')).toBe(false);
  });

  it('says why a run failed, and handles missing data', () => {
    const m = wfRunScreen(ctx(run({ status: 'failed', error: 'a: boom', steps: [] })), 'WF · run');
    expect(m.sections[0].title).toBe('Why the run failed');
    expect(m.sections[0].rows![0].cells[1].v).toBe('a: boom');
    expect(wfRunScreen(ctx(undefined, { loading: true }), 'x').sections[0].callout).toBe('Loading the run…');
    expect(wfRunScreen(ctx(undefined, { missing: true }), 'x').sections[0].callout).toMatch(/not available on this environment/);
  });

  it('shows the users’ feedback on the answer (Ask AI ratings), newest first', () => {
    const fb = [
      { id: 'f2', rating: 2, comment: 'Wrong period.', source: 'askai', message_id: 'm-1', created_at: '2026-11-26T11:59:30Z' },
      { id: 'f1', rating: 5, comment: null, source: 'askai', message_id: 'm-1', created_at: '2026-11-26T11:50:00Z' },
    ];
    const m = wfRunScreen(ctx(run({ steps: [step('in', 'entry', 'done', 0)], feedback: fb })), 'WF · run');
    const s = m.sections.find((x) => x.title === 'User feedback')!;
    expect(s.badge).toBe('2');
    expect(s.rows!.map((r) => [r.cells[0].v, r.cells[0].sub, r.cells[1].v, r.cells[2].v])).toEqual([
      ['2 / 5', 'Not useful', 'Wrong period.', 'askai'],
      ['5 / 5', 'Useful', '—', 'askai'],
    ]);
    // no feedback: no section
    expect(wfRunScreen(ctx(run({ steps: [] })), 'x').sections.some((x) => x.title === 'User feedback')).toBe(false);
  });

  it('names the step where a timed-out run stopped and says what to change', () => {
    const steps = [
      { node_id: 'in', kind: 'entry', label: 'Request', status: 'done', seq: 0 },
      { node_id: 'ag', kind: 'agent', label: 'askai_poc_indicators', status: 'running', seq: 1 },
      { node_id: 'out', kind: 'output', label: 'Answer', status: 'pending', seq: null },
    ].map((s) => ({ input: null, output: null, note: null, job_id: null, attempts: 1, started_at: null, finished_at: null, chosen: null, ...s })) as unknown as WfRunRec['steps'];
    const m = wfRunScreen(ctx(run({ status: 'failed', error: 'The workflow ran longer than its time limit (60 s).', steps })), 'WF · run');
    const why = m.sections[0];
    expect(why.rows![0].cells[1].v).toMatch(/^Stopped at askai_poc_indicators \(agent\)\. It took longer than the time limit/);
    expect(why.rows![1].cells[1].v).toMatch(/raise Max duration/);
    expect(why.sacts!.map((a) => a.l)).toEqual(['Open workflow']);
    const pills = m.sections.find((s) => s.title === 'Steps')!.rows!.map((r) => r.cells[2].p![1]);
    expect(pills).toEqual(['Succeeded', 'Stopped']);
    expect(m.sections.find((s) => s.title === 'Not run')!.rows![0].cells[2].p![1]).toBe('Not reached');
  });

  it('shows a run Ask AI started: the application, its conversation and who answered', () => {
    const meta = { source: 'askai', session_id: 's-1', message_id: 'm-1' };
    const outcome = {
      parts: [{ step: 'v', label: 'Numeric verifier', kind: 'review', by: ['askai_composer_agent'], text: 'A' }],
      by: ['askai_composer_agent'], route: [{ step: 'r', label: 'Router', to: ['askai_data_agent'] }],
      checks: [{ step: 'v', label: 'Numeric verifier', passed: true, note: 'ok' }], verified: true, fallback: false,
    };
    const r = run({ trigger: 'app', created_by: 'askai', meta, context: 'User: hi\nAssistant: hello', outcome, steps: [step('in', 'entry', 'done', 0)] });
    const rows = wfRunScreen(ctx(r), 'WF · run').sections.find((s) => s.title === 'Run')!.rows!;
    const kv = Object.fromEntries(rows.map((x) => [x.cells[0].v, [x.cells[1].v, x.cells[1].sub]]));
    expect(kv['Conversation so far'][0]).toBe('User: hi\nAssistant: hello');
    expect(kv['Answered by']).toEqual(['askai_composer_agent', 'Every check passed']);
    expect(kv['Version']).toEqual(['v1', 'Started by Ask AI']);
    expect(kv['Ask AI conversation']).toEqual(['s-1', 'Message m-1']);
    expect(toWfRun(r, NOW).caller).toBe('Ask AI');
    expect(toWfRun(run({ trigger: 'app', meta: { source: 'crm' } }), NOW).caller).toBe('crm');
    expect(toWfRun(run({ trigger: 'app', meta: {} }), NOW).caller).toBe('An application');
    // a test run shows none of it
    const plain = wfRunScreen(ctx(run({ steps: [] })), 'x').sections.find((s) => s.title === 'Run')!.rows!.map((x) => x.cells[0].v);
    expect(plain).toEqual(['Request', 'Answer', 'Version', 'Started', 'Duration']);
  });
});
