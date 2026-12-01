/**
 * Evaluation screens of the live tenant (platform API) as ScreenModels:
 * test sets, one test set with its questions and runs, one run with a result
 * per question (and the comparison with an earlier run), and the Evaluation
 * tab of a KAP agent. Pure: context in, model out.
 */
import { act, cell, fr } from '@/engine/build';
import type { Action, CardItem, KV, Row, ScreenModel, Section } from '@/engine/types';
import type { EvalCase, EvalResult, EvalRun, EvalSchedule, EvalSet } from '@/api/platformEval';
import { EVAL_FEATURE_MISSING } from '@/api/platformEval';
import { relTime } from '@/features/v35/agents/fromKap';
import { friendlyError } from '@/lib/friendlyError';
import {
  agentChanges, CHANGE_PILL, compareHeadline, compareRuns, fmtMs, fmtTokens, isActiveRun, judgeLine, passTrend, pct, resultPill, runLabelOf, runOutcome, runPill, scheduleText, score5,
  summaryStats, targetLabel, TRIGGER_L, WF_GATE_MIN, wfGate,
} from './evalView';
import type { EvalState } from './evalLive';

export interface EvalNav {
  sets: () => void;
  set: (id: string) => void;
  run: (id: string, vs?: string) => void;
  /** agent page by agent name */
  agent: (name: string) => void;
  trace: (jobId: string) => void;
  /** workflow page (Evaluation tab) */
  workflow: (id: string) => void;
  /** one workflow run */
  wfRun: (workflowId: string, runId: string) => void;
  /** the Playground on an agent, with a question */
  playground?: (agent: string, q?: string) => void;
}

/** What a run or schedule targets: an agent (KAP id) or a workflow (and version). */
export interface EvalTarget {
  setId?: string;
  agentId?: string;
  workflowId?: string;
  version?: string;
}

export interface EvalActions {
  newSet: () => void;
  editSet: (s: EvalSet) => void;
  deleteSet: (s: EvalSet) => void;
  addCase: (s: EvalSet) => void;
  editCase: (s: EvalSet, c: EvalCase) => void;
  deleteCase: (s: EvalSet, c: EvalCase) => void;
  importCsv: (s: EvalSet) => void;
  /** start a run; preset the test set and/or the target */
  run: (p: EvalTarget) => void;
  /** automatic runs of a test set */
  addSchedule: (p: EvalTarget) => void;
  editSchedule: (s: EvalSchedule) => void;
  deleteSchedule: (s: EvalSchedule) => void;
  cancel: (r: EvalRun) => void;
  removeRun: (r: EvalRun) => void;
  compareWith: (r: EvalRun) => void;
  /** a failed question's real answer becomes the reference answer after review */
  useAnswer: (r: EvalRun, x: EvalResult) => void;
}

export interface EvalCtx {
  st: EvalState | undefined;
  loading: boolean;
  error: string | null;
  now: number;
  canEdit: boolean;
  canRun: boolean;
  /** KAP agents: id = KAP id */
  agents: { id: string; name: string }[];
  /** platform workflows and their versions */
  workflows: { id: string; name: string; versions: { v: string; st: string }[] }[];
  a: EvalActions;
  go: EvalNav;
}

export const INTRO =
  'A test set is a list of questions with the facts a correct answer must contain. Running it sends every question to a KAP agent as a real job (traced in Monitoring), checks the facts in each answer (numbers are compared as numbers) and asks an AI judge for correctness, grounding in what the tools returned, and completeness. Run it again after changing the prompt, model or data, and compare.';

const row = (key: string, cells: Row['cells'], acts: Action[] = []): Row => ({ key, cells, acts });
const trunc = (s: string, n = 110) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

function stateSections(c: EvalCtx): Section[] | null {
  if (c.st?.missing) return [{ callout: EVAL_FEATURE_MISSING }];
  if (c.error && !c.st) return [{ callout: `Could not load evaluations from the platform API: ${c.error}` }];
  return null;
}

const runLabel = runLabelOf;

// ================================================================ runs table (shared)
function runsSection(c: EvalCtx, runs: EvalRun[], title: string, opts: { showSet?: boolean; showAgent?: boolean; empty?: string; sacts?: Action[] } = {}): Section {
  const { showSet = true, showAgent = true } = opts;
  return {
    title,
    badge: String(runs.length),
    sacts: opts.sacts,
    mode: 'inline',
    empty: opts.empty ?? (c.loading ? 'Loading runs…' : 'No evaluation runs yet.'),
    cols: [...(showAgent ? ['Agent or workflow'] : []), ...(showSet ? ['Test set'] : []), 'Result', 'Pass rate', 'Judge', 'When'],
    rows: runs.map((r) => ({
      ...row('er:' + r.id, [
        ...(showAgent ? [cell(targetLabel(r), { sub: r.label || (r.target_kind === 'workflow' ? 'Workflow' : undefined) })] : []),
        ...(showSet ? [cell(r.set_name)] : []),
        cell('', { p: runPill(r), sub: r.regressed && r.regress_reason ? trunc(r.regress_reason, 90) : runOutcome(r) }),
        cell(pct(r.summary?.pass_rate), { bar: r.summary?.pass_rate ?? null }),
        cell(r.options?.judge ? score5(r.summary?.correctness) : 'Off'),
        cell(relTime(r.started_at ?? r.created_at, c.now), { sub: r.trigger && r.trigger !== 'manual' ? TRIGGER_L[r.trigger] : undefined }),
      ]),
      onClick: () => c.go.run(r.id),
    })),
  };
}

// ================================================================ test sets
export function setsScreen(c: EvalCtx): ScreenModel {
  const head = {
    title: 'Evaluations',
    sub: 'Questions with known answers, run against agents and workflows.',
    acts: c.canRun ? [act('Run evaluation', () => c.a.run({}))] : [],
    add: c.canEdit ? act('New test set', c.a.newSet, 'primary') : undefined,
  };
  const blocked = stateSections(c);
  if (blocked) return { head, sections: blocked };
  const sets = c.st?.sets ?? [];
  const runs = c.st?.runs ?? [];
  const done = runs.filter((r) => r.summary?.pass_rate != null);
  const latest = done[0];
  const regressed = runs.slice(0, 20).filter((r) => r.regressed).length;
  const fullRun = (s: EvalSet) => runs.find((r) => r.id === s.last_run?.id);
  return {
    head,
    sections: [
      // at a glance
      ...(sets.length
        ? [
            {
              stats: [
                { k: 'Test sets', v: String(sets.length), c: 'var(--brand)' },
                { k: 'Questions', v: String(sets.reduce((n, s) => n + s.case_count, 0)), c: 'var(--neutral-500)' },
                { k: 'Latest pass rate', v: latest ? pct(latest.summary!.pass_rate) : '—', c: latest && (latest.summary!.pass_rate ?? 0) >= 0.8 ? 'var(--success)' : 'var(--warning)' },
                { k: 'Regressions (last 20 runs)', v: String(regressed), c: regressed ? 'var(--danger)' : 'var(--neutral-500)' },
              ],
            } as Section,
          ]
        : []),
      {
        title: 'Test sets',
        empty: c.loading ? 'Loading test sets…' : 'No test sets yet. Create one with the questions you checked by hand, or import them from a CSV file.',
        cards: sets.map((s): CardItem => {
          const lr = fullRun(s);
          return {
            key: 'es:' + s.id,
            title: s.name,
            sub: s.description || `${s.case_count} ${s.case_count === 1 ? 'question' : 'questions'}`,
            tag: `${s.case_count} ${s.case_count === 1 ? 'question' : 'questions'}`,
            meter: s.last_run ? { label: 'Last pass rate', v: lr?.summary?.pass_rate ?? null } : undefined,
            facts: [{ k: 'Last run', v: s.last_run ? `${s.last_run.agent_name ?? '—'} · ${relTime(s.last_run.created_at, c.now)}` : 'Never run' }],
            status: s.last_run ? runPill(s.last_run as EvalRun) : undefined,
            acts: c.canRun && s.case_count ? [act('Run', () => c.a.run({ setId: s.id }), 'primary')] : [],
            onClick: () => c.go.set(s.id),
          };
        }),
      },
      runsSection(c, runs.slice(0, 50), 'Recent runs'),
    ],
  };
}

// ================================================================ one test set
function caseKv(x: EvalCase): KV[] {
  return [
    { k: 'Question', v: x.question },
    { k: 'Reference answer', v: x.expected || '— (the judge checks against the evidence only)' },
    { k: 'Key facts', v: x.must_include.join('\n') || '—' },
    { k: 'Must not include', v: x.must_not_include.join('\n') || '—' },
    { k: 'Tags', v: x.tags.join(', ') || '—' },
  ];
}

export function setScreen(c: EvalCtx, setId: string): ScreenModel {
  const s = c.st?.set[setId] ?? c.st?.sets.find((x) => x.id === setId);
  const blocked = stateSections(c);
  if (blocked) return { head: { title: 'Test set' }, sections: blocked };
  if (!s) return { head: { title: 'Test set' }, sections: [{ callout: c.loading || !c.st ? 'Loading the test set…' : 'No such test set. It may have been deleted.' }] };
  const cases = s.cases;
  const runs = (c.st?.runs ?? []).filter((r) => r.set_id === s.id);
  return {
    head: {
      title: s.name,
      sub: s.description || undefined,
      acts: c.canEdit ? [act('Edit', () => c.a.editSet(s)), act('Delete', () => c.a.deleteSet(s))] : [],
      add: c.canRun && s.case_count ? act('Run evaluation', () => c.a.run({ setId: s.id }), 'primary') : undefined,
    },
    sections: [
      {
        title: 'Questions',
        badge: String(cases?.length ?? s.case_count),
        note: 'Key facts are looked for word for word in every answer; the AI judge (when on for a run) compares each answer with the reference answer. "a | b" accepts either. Numbers match at the precision you write: 2.6 accepts 2.62, 2.62 does not accept 2.6.',
        sacts: c.canEdit ? [act('Add question', () => c.a.addCase(s), 'primary'), act('Import CSV', () => c.a.importCsv(s))] : [],
        mode: 'panel',
        empty: !cases ? 'Loading questions…' : 'No questions yet. Add them one by one or import a CSV.',
        cols: ['#', 'Question', 'Reference answer', 'Key facts'],
        rows: (cases ?? []).map((x, i) => ({
          key: 'ec:' + x.id,
          cells: [cell(String(i + 1)), cell(trunc(x.question), { sub: x.tags.join(', ') || undefined }), cell(x.expected ? trunc(x.expected, 70) : '—'), cell(x.must_include.join(' · ') || '—')],
          kv: caseKv(x),
          keepKv: true,
          acts: c.canEdit ? [act('Edit', () => c.a.editCase(s, x)), act('Delete', () => c.a.deleteCase(s, x), 'danger')] : [],
        })),
      },
      { ...runsSection(c, runs, 'Runs of this test set', { showSet: false, empty: 'Not run yet.' }), note: trendNote(runs) },
      schedulesSection(c, (c.st?.schedules ?? []).filter((x) => x.set_id === s.id), { setId: s.id }),
    ],
  };
}

/** "Pass rate over the last runs: 50% → 75% → 100%" per target. */
export function trendNote(runs: EvalRun[]): string | undefined {
  const by = new Map<string, EvalRun[]>();
  for (const r of runs) {
    const k = targetLabel({ ...r, version: null });
    by.set(k, [...(by.get(k) ?? []), r]);
  }
  const lines = [...by.entries()]
    .map(([k, rs]) => [k, passTrend(rs).slice(-6)] as const)
    .filter(([, t]) => t.length > 1)
    .map(([k, t]) => `${k}: ${t.map((x) => pct(x)).join(' → ')}`);
  return lines.length ? 'Pass rate over the last runs · ' + lines.join(' · ') : undefined;
}

function schedTarget(c: EvalCtx, s: EvalSchedule): string {
  if (s.target_kind === 'workflow') return (c.workflows.find((w) => w.id === s.workflow_id)?.name ?? s.workflow_id ?? '—') + ' (published version)';
  return c.agents.find((a) => a.id === s.agent_id)?.name ?? (s.agent_id ?? '').slice(0, 8);
}

/** Automatic runs: on a schedule and/or after new data; a drop is marked as a regression. */
export function schedulesSection(c: EvalCtx, scheds: EvalSchedule[], preset: EvalTarget): Section {
  const sets = c.st?.sets ?? [];
  return {
    title: 'Automatic runs',
    badge: String(scheds.length),
    note: 'Runs the test set on a schedule, or after a PostgreSQL export reloads the data of the agent (or of the workflow’s agents). A run whose pass rate falls, or where a question that passed now fails, is marked Regressed.',
    sacts: c.canEdit && sets.length ? [act('Add automatic run', () => c.a.addSchedule(preset))] : [],
    mode: 'inline',
    empty: 'None. Add one to catch regressions without running the test set by hand.',
    cols: ['Test set', 'Agent or workflow', 'When', 'Next run', 'Last run'],
    rows: scheds.map((s) => {
      const last = s.last_run_id ? (c.st?.runs ?? []).find((r) => r.id === s.last_run_id) : undefined;
      return row(
        'sc:' + s.id,
        [
          cell(sets.find((x) => x.id === s.set_id)?.name ?? '—'),
          cell(schedTarget(c, s)),
          cell(scheduleText(s)),
          cell(s.enabled && s.next_run_at ? relTime(s.next_run_at, c.now).replace(' ago', '').replace('just now', 'now') : s.on_data ? 'When new data arrives' : '—'),
          last ? cell('', { p: runPill(last), sub: relTime(last.created_at, c.now) }) : cell('Not yet'),
        ],
        [...(last ? [act('Open run', () => c.go.run(last.id))] : []), ...(c.canEdit ? [act('Edit', () => c.a.editSchedule(s)), act('Delete', () => c.a.deleteSchedule(s), 'danger')] : [])],
      );
    }),
  };
}

// ================================================================ one run
function resultKv(x: EvalResult): KV[] {
  const m = x.metrics ?? {};
  const kv: KV[] = [
    { k: 'Question', v: x.question },
    { k: 'Answer', v: x.answer || (x.status === 'pending' || x.status === 'submitted' ? 'Not answered yet' : '— (no answer)') },
    { k: 'Reference answer', v: x.expected || '—' },
  ];
  if (x.reason) kv.push({ k: x.passed ? 'Judge note' : 'Why it failed', v: x.reason });
  if (x.checks?.length) kv.push({ k: 'Facts', v: x.checks.map((ch) => `${ch.ok ? '✓' : '✗'} ${ch.kind === 'excludes' ? 'not ' : ''}${ch.term}`).join('\n') });
  if (x.judge) kv.push({ k: 'Judge', v: judgeLine(x.judge) + (x.judge.model ? ` (${x.judge.model})` : '') });
  kv.push({ k: 'Time', v: `${fmtMs(m.latency_ms)}${m.queue_ms ? ` · queued ${fmtMs(m.queue_ms)}` : ''}` });
  if (m.tools?.length) kv.push({ k: 'Tools', v: m.tools.join(', ') + (m.tool_errors ? ` · ${m.tool_errors} failed` : '') });
  if (m.tokens != null) kv.push({ k: 'Tokens', v: fmtTokens(m.tokens) });
  if (m.steps?.length) kv.push({ k: 'Workflow steps', v: m.steps.join('\n') });
  if (x.error) kv.push({ k: 'Error', v: x.error });
  if (x.job_id) kv.push({ k: 'KAP job', v: x.job_id, mono: true });
  if (x.wf_run_id) kv.push({ k: 'Workflow run', v: x.wf_run_id, mono: true });
  return kv;
}

function factsCell(x: EvalResult) {
  const ch = x.checks ?? [];
  if (!ch.length) return cell(x.status === 'scored' ? 'No facts set' : '—');
  const ok = ch.filter((y) => y.ok).length;
  const miss = ch.filter((y) => !y.ok).map((y) => y.term);
  return cell(`${ok} / ${ch.length}`, { sub: miss.length ? 'Missing ' + trunc(miss.join(', '), 60) : undefined });
}

export type ResultFilter = 'all' | 'failed' | 'errors';
const isErr = (x: EvalResult) => x.status === 'error' || (!!x.error && x.passed !== true);
const isWrong = (x: EvalResult) => x.passed === false && !isErr(x);

export function runScreen(c: EvalCtx, runId: string, vsId?: string | null, show: ResultFilter = 'all', setShow?: (f: ResultFilter) => void): ScreenModel {
  const blocked = stateSections(c);
  if (blocked) return { head: { title: 'Evaluation run' }, sections: blocked };
  const r = c.st?.run[runId] ?? c.st?.runs.find((x) => x.id === runId);
  if (!r) return { head: { title: 'Evaluation run' }, sections: [{ callout: c.loading || !c.st ? 'Loading the run…' : 'No such run. It may have been deleted.' }] };
  const active = isActiveRun(r);
  const o = r.options;
  const results = c.st?.run[runId]?.results;
  const vs = vsId ? c.st?.run[vsId] : undefined;
  const sections: Section[] = [];
  const wf = r.target_kind === 'workflow';
  if (r.status === 'failed') sections.push({ callout: `The run stopped: ${r.error ?? 'unknown error'}. Results so far are kept below.` });
  if (r.regressed) sections.push({ callout: `Regressed against the previous run: ${r.regress_reason ?? 'the pass rate fell'}. Use Compare with… to see every question.` });
  if (active) sections.push({ callout: `Running: ${runOutcome(r)}.` });
  const timedOut = (results ?? []).filter((x) => /time limit|timed? ?out/i.test(`${x.error ?? ''} ${x.reason ?? ''}`)).length;
  if (timedOut)
    sections.push({
      callout: `${timedOut} of ${results!.length} questions hit a time limit, so they were not really answered. ${wf ? 'Raise the workflow’s Max duration or its agent step timeouts (Designer)' : `Raise the agent’s Timeout (Configuration → Limits)`}, or run fewer questions at a time (this run: ${o.parallel}).`,
      sacts: wf ? (r.workflow_id ? [act('Open workflow', () => c.go.workflow(r.workflow_id!))] : []) : r.agent_name ? [act('Open agent', () => c.go.agent(r.agent_name!))] : [],
    });
  sections.push({ stats: summaryStats(r.summary, o.judge) });
  sections.push({
    form: true,
    title: 'Run',
    rows: [
      fr('Test set', r.set_name, '', [act('Open', () => c.go.set(r.set_id))]),
      wf
        ? fr('Workflow', targetLabel(r), r.agent?.status ? `${r.agent.status} version when the run started` : '', r.workflow_id ? [act('Open', () => c.go.workflow(r.workflow_id!))] : [])
        : fr('Agent', targetLabel(r), [r.agent?.model_ref && `Model ${r.agent.model_ref}`, r.agent?.collections?.length ? `Collections ${r.agent.collections.join(', ')}` : ''].filter(Boolean).join(' · '), r.agent_name ? [act('Open', () => c.go.agent(r.agent_name!))] : []),
      fr('Started by', TRIGGER_L[r.trigger ?? 'manual']),
      fr('Scoring', o.judge ? `Facts and AI judge` : 'Facts only', o.judge ? `Passes with every fact found and correctness ≥ ${o.min_correctness}/5${o.min_grounding ? ` and grounding ≥ ${o.min_grounding}/5` : ''}` : 'Passes when every fact is found'),
      fr('Started', relTime(r.started_at ?? r.created_at, c.now), r.finished_at ? `Finished ${relTime(r.finished_at, c.now)} · took ${fmtMs(Date.parse(r.finished_at) - Date.parse(r.started_at ?? r.created_at))}` : RUN_STATUS_SUB[r.status] ?? ''),
      ...(r.label ? [fr('Label', r.label)] : []),
    ],
  });
  const all = results ?? [];
  const nWrong = all.filter(isWrong).length;
  const nErr = all.filter(isErr).length;
  // finished runs: problems first, so they are what you see
  const rank = (x: EvalResult) => (active ? 0 : isWrong(x) ? 0 : isErr(x) ? 1 : 2);
  const shown = all
    .filter((x) => (show === 'failed' ? isWrong(x) : show === 'errors' ? isErr(x) : true))
    .sort((a, b) => rank(a) - rank(b) || a.position - b.position);
  const tab = (f: ResultFilter, l: string): Action => act(l, () => setShow?.(f), show === f ? 'primary' : 'outline');
  sections.push({
    title: 'Questions',
    badge: results ? String(results.length) : undefined,
    note: 'Click a question for the answer, the facts, the judge’s note and the trace.',
    sacts: setShow && all.length ? [tab('all', `All ${all.length}`), tab('failed', `Wrong answers ${nWrong}`), tab('errors', `Errors ${nErr}`)] : [],
    mode: 'panel',
    empty: results ? (show === 'all' ? 'This run has no questions.' : show === 'failed' ? 'No wrong answers.' : 'No errors.') : 'Loading results…',
    cols: ['#', 'Question', 'Result', 'Facts', ...(o.judge ? ['Judge'] : []), 'Time'],
    rows: shown.map((x) => ({
      key: 'rr:' + x.id,
      cells: [
        cell(String(x.position + 1)),
        cell(trunc(x.question), { sub: x.passed === false && x.reason ? trunc(x.reason, 100) : x.error ? trunc(friendlyError(x.error).split('\nDetails:')[0], 100) : undefined }),
        cell('', { p: resultPill(x) }),
        factsCell(x),
        ...(o.judge ? [cell(x.judge?.correctness != null ? `${x.judge.correctness} / 5` : x.judge?.error ? 'Unavailable' : '—', { sub: x.judge?.grounding != null ? `grounded ${x.judge.grounding}` : undefined })] : []),
        cell(fmtMs(x.metrics?.latency_ms)),
      ],
      kv: resultKv(x),
      keepKv: true,
      acts: [
        ...(x.job_id ? [act('Open trace', () => c.go.trace(x.job_id!))] : []),
        ...(x.wf_run_id && r.workflow_id ? [act('Open workflow run', () => c.go.wfRun(r.workflow_id!, x.wf_run_id!))] : []),
        ...(r.agent_name && c.go.playground ? [act('Try in Playground', () => c.go.playground!(r.agent_name!, x.question))] : []),
        ...(c.canEdit && x.case_id ? [act('Edit in test set', () => c.go.set(r.set_id))] : []),
        ...(c.canEdit && x.case_id && x.answer && x.status === 'scored' && !x.passed ? [act('Use as reference answer', () => c.a.useAnswer(r, x))] : []),
      ],
    })),
  });
  if (vs) sections.push(...compareSections(c, vs, r));
  return {
    head: {
      title: `${r.set_name} · ${targetLabel(r)}`,
      status: runPill(r),
      sub: r.label || undefined,
      acts: [
        ...(active && c.canRun ? [act('Cancel run', () => c.a.cancel(r))] : []),
        ...(!active ? [act('Compare with…', () => c.a.compareWith(r))] : []),
        ...(!active && c.canEdit ? [act('Delete', () => c.a.removeRun(r))] : []),
      ],
      add:
        c.canRun && !active
          ? act('Run again', () => c.a.run(wf ? { setId: r.set_id, workflowId: r.workflow_id ?? undefined, version: r.version ?? undefined } : { setId: r.set_id, agentId: r.agent_id ?? undefined }), 'primary')
          : undefined,
    },
    sections,
  };
}

const RUN_STATUS_SUB: Partial<Record<EvalRun['status'], string>> = { queued: 'Waiting for the worker', running: 'Still running', cancelled: 'Cancelled' };

/** Baseline `a` (earlier) against `b` (this run). */
export function compareSections(c: EvalCtx, a: EvalRun, b: EvalRun): Section[] {
  if (!a.results || !b.results) return [{ title: 'Comparison', callout: 'Loading the other run…' }];
  const rows = compareRuns(a, b);
  const changes = agentChanges(a, b);
  const sa = a.summary;
  const sb = b.summary;
  return [
    {
      group: `Compared with ${runLabel(a, c.now)}`,
      title: compareHeadline(rows),
      note: `Pass rate ${pct(sa?.pass_rate)} → ${pct(sb?.pass_rate)} · correctness ${score5(sa?.correctness)} → ${score5(sb?.correctness)}`,
      sacts: [act('Open that run', () => c.go.run(a.id)), act('Stop comparing', () => c.go.run(b.id), 'ghost')],
      mode: 'inline',
      cols: ['Question', 'Before', 'Now', 'Change'],
      rows: rows.map((x) =>
        row('cmp:' + x.key, [
          cell(trunc(x.question)),
          x.a ? cell('', { p: resultPill(x.a) }) : cell('—'),
          x.b ? cell('', { p: resultPill(x.b) }) : cell('—'),
          cell('', { p: CHANGE_PILL[x.change] }),
        ]),
      ),
    },
    { callout: changes.length ? 'What changed in the agent between the runs: ' + changes.join('; ') + '.' : 'The agent’s settings were the same in both runs; differences come from the data or the model’s variation.' },
  ];
}

// ================================================================ agent tab
export function agentEvalSections(c: EvalCtx, kapId: string): Section[] {
  const blocked = stateSections(c);
  if (blocked) return blocked;
  const runs = (c.st?.runs ?? []).filter((r) => r.agent_id === kapId);
  const sets = c.st?.sets ?? [];
  const last = runs.find((r) => r.status === 'succeeded');
  const sections: Section[] = [];
  if (last?.regressed) sections.push({ callout: `The latest evaluation regressed: ${last.regress_reason ?? 'the pass rate fell'}.` });
  if (last?.summary)
    sections.push({
      form: true,
      title: 'Latest result',
      rows: [
        fr('Test set', last.set_name, relTime(last.finished_at ?? last.created_at, c.now), [act('Open run', () => c.go.run(last.id))]),
        fr('Passed', `${last.summary.passed} of ${last.summary.total}`, `Pass rate ${pct(last.summary.pass_rate)}`),
        ...(last.options.judge ? [fr('Judge', `Correctness ${score5(last.summary.correctness)}`, `Grounding ${score5(last.summary.grounding)} · completeness ${score5(last.summary.completeness)}`)] : []),
        fr('Latency', `p95 ${fmtMs(last.summary.latency_ms_p95)}`, `Average ${fmtMs(last.summary.latency_ms_avg)}`),
      ],
    });
  sections.push(
    runsSection(c, runs, 'Evaluation runs', {
      showAgent: false,
      empty: sets.length ? 'This agent has not been evaluated yet. Run a test set against it.' : 'No test sets yet. Create one under Evaluation datasets.',
      sacts: [...(c.canRun && sets.length ? [act('Run evaluation', () => c.a.run({ agentId: kapId }), 'primary')] : []), act('Test sets', c.go.sets)],
    }),
  );
  sections[sections.length - 1].note = trendNote(runs);
  sections.push(schedulesSection(c, (c.st?.schedules ?? []).filter((s) => s.agent_id === kapId), { agentId: kapId }));
  return sections;
}

// ================================================================ workflow tab
/** The Evaluation tab of a workflow: the publish gate of its draft, its runs and automatic runs. */
export function workflowEvalSections(c: EvalCtx, wfId: string, draft: { v: string; cfg: unknown } | null): Section[] {
  const blocked = stateSections(c);
  if (blocked) return blocked;
  const runs = (c.st?.runs ?? []).filter((r) => r.workflow_id === wfId);
  const sets = c.st?.sets ?? [];
  const sections: Section[] = [];
  if (draft) {
    const g = wfGate(runs, wfId, draft.v, draft.cfg);
    // the gate as a card: where the draft stands against the pass rate it needs
    sections.push({
      title: 'Publish gate',
      cards: [
        {
          key: 'gate',
          title: `Draft ${draft.v}`,
          sub: `Can be published once an evaluation of this draft passes ${pct(WF_GATE_MIN)} of its questions.`,
          meter: { label: g.run ? `Pass rate · ${g.run.set_name}` : 'Pass rate', v: g.run?.summary?.pass_rate ?? null, goal: WF_GATE_MIN },
          status: g.ok ? ['approved', g.text] : ['hold', g.text],
          acts: [...(g.run ? [act('Open run', () => c.go.run(g.run!.id))] : []), ...(c.canRun && sets.length ? [act(`Evaluate ${draft.v}`, () => c.a.run({ workflowId: wfId, version: draft.v }), 'primary')] : [])],
        },
      ],
    });
  }
  const last = runs.find((r) => r.status === 'succeeded');
  if (last?.regressed) sections.push({ callout: `The latest evaluation regressed: ${last.regress_reason ?? 'the pass rate fell'}.` });
  sections.push({
    ...runsSection(c, runs, 'Evaluation runs', {
      empty: sets.length ? 'Not evaluated yet.' : 'No test sets yet. Create one under Evaluation datasets.',
      sacts: [...(c.canRun && sets.length ? [act('Run evaluation', () => c.a.run({ workflowId: wfId }))] : []), act('Test sets', c.go.sets)],
    }),
    note: trendNote(runs),
  });
  sections.push(schedulesSection(c, (c.st?.schedules ?? []).filter((s) => s.workflow_id === wfId), { workflowId: wfId }));
  return sections;
}
