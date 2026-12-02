/**
 * Evaluations (live tenant, platform API): labels, formatting, CSV import of
 * test questions and the comparison of two runs. Pure: no React, no fetches.
 */
import type { DsStatus } from '@/engine/types';
import type { EvalCaseIn, EvalResult, EvalRun, EvalRunStatus, EvalSchedule, EvalSummary, EvalTrigger } from '@/api/platformEval';
import { relTime } from '@/features/v35/agents/fromKap';

// ------------------------------------------------------------------ labels
export const RUN_STATUS_L: Record<EvalRunStatus, string> = { queued: 'Queued', running: 'Running', succeeded: 'Finished', failed: 'Failed', cancelled: 'Cancelled' };

/** The run's label, or when it started. */
export function runLabelOf(r: Pick<EvalRun, 'label' | 'created_at'>, now = Date.now()): string {
  return r.label || `Run ${relTime(r.created_at, now)}`;
}

export const isActiveRun =(r: Pick<EvalRun, 'status'> | null | undefined) => !!r && (r.status === 'queued' || r.status === 'running');

export function pct(x: number | null | undefined): string {
  return x == null ? '—' : `${Math.round(x * 100)}%`;
}

export function score5(x: number | null | undefined): string {
  return x == null ? '—' : `${Math.round(x * 10) / 10} / 5`;
}

export function fmtMs(ms: number | null | undefined): string {
  if (ms == null) return '—';
  if (ms < 1000) return `${ms} ms`;
  const s = ms / 1000;
  if (s < 60) return `${(Math.round(s * 10) / 10).toFixed(1)} s`;
  const m = Math.floor(s / 60);
  return `${m} min ${Math.round(s - m * 60)} s`;
}

export function fmtTokens(n: number | null | undefined): string {
  if (n == null) return '—';
  return n >= 10_000 ? `${Math.round(n / 1000)}k` : n.toLocaleString('en-US');
}

/** "7 of 10 passed", or progress while the run is going. */
export function runOutcome(r: Pick<EvalRun, 'status' | 'summary'>): string {
  const s = r.summary;
  if (!s) return isActiveRun(r) ? 'Starting' : RUN_STATUS_L[r.status];
  if (isActiveRun(r)) return `${s.done} of ${s.total} answered`;
  return `${s.passed} of ${s.total} passed`;
}

/** Status pill of a run: running, all passed, some failed, failed, cancelled. */
export function runPill(r: Pick<EvalRun, 'status' | 'summary'>): [DsStatus, string] {
  if (isActiveRun(r)) return ['submitted', r.status === 'queued' ? 'Queued' : 'Running'];
  if (r.status === 'failed') return ['rejected', 'Run failed'];
  if (r.status === 'cancelled') return ['draft', 'Cancelled'];
  if ((r as Partial<EvalRun>).regressed) return ['rejected', 'Regressed'];
  const s = r.summary;
  if (!s || !s.total) return ['draft', 'No questions'];
  if (s.passed === s.total) return ['approved', 'All passed'];
  if (s.passed === 0) return ['rejected', 'None passed'];
  return ['hold', `${s.total - s.passed} failed`];
}

export function resultPill(r: Pick<EvalResult, 'status' | 'passed'>): [DsStatus, string] {
  switch (r.status) {
    case 'pending':
      return ['draft', 'Waiting'];
    case 'submitted':
      return ['submitted', 'In progress'];
    case 'answered':
      return ['submitted', 'Scoring'];
    case 'error':
      return ['rejected', 'Error'];
    default:
      return r.passed ? ['approved', 'Passed'] : ['rejected', 'Failed'];
  }
}

/** The judge's three scores in one line, e.g. "Correct 5 · Grounded 4 · Complete 5". */
export function judgeLine(j: EvalResult['judge']): string {
  if (!j) return '';
  if (j.error) return `Judge unavailable: ${j.error}`;
  const parts: string[] = [];
  if (j.correctness != null) parts.push(`Correct ${j.correctness}`);
  if (j.grounding != null) parts.push(`Grounded ${j.grounding}`);
  if (j.completeness != null) parts.push(`Complete ${j.completeness}`);
  return parts.join(' · ');
}

/** Top-of-run figures. */
export function summaryStats(s: EvalSummary | null, judged: boolean): { k: string; v: string; c: string }[] {
  if (!s) return [];
  return [
    { k: 'Pass rate', v: pct(s.pass_rate), c: s.pass_rate == null ? 'var(--neutral-500)' : s.pass_rate >= 0.8 ? 'var(--success)' : s.pass_rate >= 0.5 ? 'var(--warning)' : 'var(--danger)' },
    { k: 'Passed', v: `${s.passed} / ${s.total}`, c: 'var(--success)' },
    // a wrong answer is the agent's; an error (time limit, KAP failure) is the run's
    { k: 'Wrong answers', v: String(s.failed), c: 'var(--danger)' },
    { k: 'Errors', v: String(s.errors), c: 'var(--warning)' },
    { k: 'Facts found', v: s.checks_total ? `${s.checks_passed} / ${s.checks_total}` : '—', c: 'var(--brand)' },
    ...(judged ? [{ k: 'Correctness', v: score5(s.correctness), c: 'var(--info)' }, { k: 'Grounding', v: score5(s.grounding), c: 'var(--info)' }] : []),
    { k: 'Latency p95', v: fmtMs(s.latency_ms_p95), c: 'var(--neutral-500)' },
  ];
}

// ------------------------------------------------------------------ terms
/** Terms typed one per line (or separated by ";"). */
export function parseTerms(text: string | null | undefined): string[] {
  return (text ?? '')
    .split(/\r?\n|;/)
    .map((t) => t.trim())
    .filter(Boolean);
}

/** '' or why a question cannot be saved: no question, nothing to check, or a sentence where a short fact belongs. */
export function caseProblem(x: EvalCaseIn): string {
  if (!x.question.trim()) return 'Enter the question.';
  if (!x.must_include?.length && !x.expected?.trim()) return 'Add the expected answer, or at least one fact the answer must include, so the answer can be checked.';
  // a sentence: more than 5 words, or a number with 2+ other words ("2.62% in April 2026"); names like "Ministry of Public Health" are fine
  const sentence = (alt: string) => {
    const w = alt.trim().split(/\s+/);
    return w.length > 5 || (w.length >= 3 && /\d/.test(alt));
  };
  const long = [...(x.must_include ?? []), ...(x.must_not_include ?? [])].find((t) => t.split('|').some(sentence));
  if (long) return `"${long}" is a sentence. Facts are found word for word, so keep each one short (a number or a name, e.g. 2.62 and April 2026) and put the full answer in Reference answer.`;
  return '';
}

/** Numbers written in a text ("2.62%", "7,984"), each once, in order: suggested facts for a new test question. */
export function numbersOf(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/(?<![\w.])-?\d{1,3}(?:,\d{3})+(?:\.\d+)?%?|(?<![\w.])-?\d+(?:\.\d+)?%?/g)) {
    const n = m[0].replace(/%$/, '');
    if (/^(19|20)\d{2}$/.test(n)) continue; // years belong with their period, e.g. "April 2026"
    if (!out.includes(n)) out.push(n);
  }
  return out;
}

export const termsText = (terms: string[] | null | undefined) => (terms ?? []).join('\n');

// ------------------------------------------------------------------ CSV import
export const CSV_COLUMNS = ['question', 'expected', 'must_include', 'must_not_include', 'tags'] as const;
export const CSV_EXAMPLE = 'question,reference answer,key facts,must not include,tags\n"What is the latest inflation rate?","The latest inflation rate is 2.62%, for April 2026.","2.62;April 2026",,inflation';

/** RFC 4180-ish: quotes, doubled quotes, commas/newlines inside quotes. Tab-separated when the header has tabs. */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, '');
  const firstLine = src.split(/\r?\n/, 1)[0] ?? '';
  const sep = firstLine.includes('\t') && !firstLine.includes(',') ? '\t' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"' && field.trim() === '') {
      field = ''; // spaces before an opening quote (indented copy) are not part of the field
      quoted = true;
    }
    else if (ch === sep) {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += ch;
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

/**
 * Header names accepted for each column: the API's names, the console's labels
 * ("Reference answer", "Key facts") and the usual spreadsheet words.
 */
const CSV_ALIASES: Record<string, (typeof CSV_COLUMNS)[number]> = {
  question: 'question', questions: 'question', q: 'question',
  expected: 'expected', expected_answer: 'expected', reference: 'expected', reference_answer: 'expected', answer: 'expected', correct_answer: 'expected',
  must_include: 'must_include', key_facts: 'must_include', facts: 'must_include', must_contain: 'must_include', required: 'must_include',
  must_not_include: 'must_not_include', must_not: 'must_not_include', must_not_contain: 'must_not_include', forbidden: 'must_not_include',
  tags: 'tags', tag: 'tags',
};

/** Questions from a CSV with a header row (question required; must_include etc. separated by ";"). */
export function parseCasesCsv(text: string): { cases: EvalCaseIn[]; errors: string[] } {
  const rows = parseCsv(text);
  if (!rows.length) return { cases: [], errors: ['The file is empty.'] };
  const raw = rows[0].map((h) => h.trim().toLowerCase().replace(/\(.*?\)/g, '').trim().replace(/[\s-]+/g, '_'));
  const head: string[] = raw.map((h) => CSV_ALIASES[h] ?? h);
  const col = (name: string) => head.indexOf(name);
  if (col('question') < 0) return { cases: [], errors: [`The first row must name the columns; "question" is required. Columns: ${CSV_COLUMNS.join(', ')}.`] };
  const unknown = head.filter((h) => h && !(CSV_COLUMNS as readonly string[]).includes(h));
  const errors: string[] = unknown.length ? [`Ignored columns: ${unknown.join(', ')}.`] : [];
  const cases: EvalCaseIn[] = [];
  rows.slice(1).forEach((r, i) => {
    const get = (name: string) => (col(name) >= 0 ? (r[col(name)] ?? '').trim() : '');
    const question = get('question');
    if (!question) {
      errors.push(`Row ${i + 2}: no question; skipped.`);
      return;
    }
    cases.push({ question, expected: get('expected'), must_include: parseTerms(get('must_include')), must_not_include: parseTerms(get('must_not_include')), tags: parseTerms(get('tags')) });
  });
  if (!cases.length && !errors.length) errors.push('The file has a header but no questions.');
  return { cases, errors };
}

/** What an import would do, shown before it runs. */
export function importPreview(text: string): { ok: boolean; lines: string[]; cases: EvalCaseIn[] } {
  if (!text.trim()) return { ok: false, lines: ['Choose a file or paste its text first.'], cases: [] };
  const { cases, errors } = parseCasesCsv(text);
  const problems = cases.map((x, i) => [i, caseProblem(x)] as const).filter(([, p]) => p);
  const noFacts = cases.filter((x) => !x.must_include?.length).length;
  const lines = [
    `${cases.length} ${cases.length === 1 ? 'question' : 'questions'} found.`,
    ...(noFacts ? [`${noFacts} without key facts: only the AI judge can check them (turn it on when you run).`] : []),
    ...errors,
    ...problems.slice(0, 3).map(([i, p]) => `Row ${i + 2}: ${p}`),
    ...(problems.length > 3 ? [`…and ${problems.length - 3} more rows to fix.`] : []),
  ];
  return { ok: cases.length > 0 && !problems.length, lines, cases };
}

// ------------------------------------------------------------------ comparing runs
export type Change = 'fixed' | 'broken' | 'still passing' | 'still failing' | 'only in A' | 'only in B' | 'not finished';

export interface CompareRow {
  key: string;
  question: string;
  a?: EvalResult;
  b?: EvalResult;
  change: Change;
}

const done = (r?: EvalResult) => !!r && (r.status === 'scored' || r.status === 'error');

/** Question by question: A = the earlier run (baseline), B = the later one. Matched by test case, else by question text. */
export function compareRuns(a: EvalRun, b: EvalRun): CompareRow[] {
  const keyOf = (r: EvalResult) => r.case_id ?? `q:${r.question.trim().toLowerCase()}`;
  const A = new Map((a.results ?? []).map((r) => [keyOf(r), r]));
  const rows: CompareRow[] = [];
  const seen = new Set<string>();
  for (const rb of b.results ?? []) {
    const k = keyOf(rb);
    seen.add(k);
    const ra = A.get(k);
    rows.push({ key: k, question: rb.question, a: ra, b: rb, change: changeOf(ra, rb) });
  }
  for (const [k, ra] of A) if (!seen.has(k)) rows.push({ key: k, question: ra.question, a: ra, change: 'only in A' });
  return rows;
}

function changeOf(a: EvalResult | undefined, b: EvalResult): Change {
  if (!a) return 'only in B';
  if (!done(a) || !done(b)) return 'not finished';
  if (a.passed && b.passed) return 'still passing';
  if (!a.passed && !b.passed) return 'still failing';
  return b.passed ? 'fixed' : 'broken';
}

export const CHANGE_PILL: Record<Change, [DsStatus, string]> = {
  fixed: ['approved', 'Fixed'],
  broken: ['rejected', 'Broken'],
  'still passing': ['approved', 'Still passing'],
  'still failing': ['hold', 'Still failing'],
  'only in A': ['draft', 'Only in the baseline'],
  'only in B': ['draft', 'New question'],
  'not finished': ['submitted', 'Not finished'],
};

/** "2 fixed · 1 broken" — the headline of a comparison. */
export function compareHeadline(rows: CompareRow[]): string {
  const n = (c: Change) => rows.filter((r) => r.change === c).length;
  const parts = [`${n('fixed')} fixed`, `${n('broken')} broken`, `${n('still failing')} still failing`, `${n('still passing')} still passing`];
  return parts.join(' · ');
}

/** What changed in the agent between two runs (from the settings saved with each run). */
export function agentChanges(a: EvalRun, b: EvalRun): string[] {
  const x = a.agent ?? {};
  const y = b.agent ?? {};
  const out: string[] = [];
  if (a.agent_id !== b.agent_id) out.push(`Different agents: ${a.agent_name ?? a.agent_id} → ${b.agent_name ?? b.agent_id}`);
  if (x.model_ref !== y.model_ref) out.push(`Model: ${x.model_ref ?? '—'} → ${y.model_ref ?? '—'}`);
  const list = (v?: string[]) => [...(v ?? [])].sort().join(', ') || 'none';
  if (list(x.collections) !== list(y.collections)) out.push(`Collections: ${list(x.collections)} → ${list(y.collections)}`);
  if (list(x.allowed_tools) !== list(y.allowed_tools)) out.push(`Tools: ${list(x.allowed_tools)} → ${list(y.allowed_tools)}`);
  if (!out.length && x.updated_at && y.updated_at && x.updated_at !== y.updated_at) out.push('Configuration changed in KAP (for example the system prompt, which KAP does not return)');
  return out;
}

/** The run before this one: same set and agent, finished, created earlier. */
export function previousRun(runs: EvalRun[], r: EvalRun): EvalRun | undefined {
  return runs
    .filter((x) => x.id !== r.id && x.set_id === r.set_id && x.agent_id === r.agent_id && x.status === 'succeeded' && Date.parse(x.created_at) < Date.parse(r.created_at))
    .sort((p, q) => Date.parse(q.created_at) - Date.parse(p.created_at))[0];
}

// ------------------------------------------------------------------ targets, triggers, schedules
export const TRIGGER_L: Record<EvalTrigger, string> = { manual: 'Started by hand', schedule: 'On schedule', data: 'After new data' };

/** "askai_indicators_agent", or "Indicator answer · v2" for a workflow version. */
/**
 * An evaluation run as a JSON export: what was evaluated and how, the summary,
 * and every question with its answer, checks, judge and links (KAP job,
 * workflow run). Questions in their test-set order.
 */
export function runExport(r: EvalRun, exportedAt = new Date().toISOString()) {
  const { results, ...run } = r;
  return {
    format: 'kap-console.eval-run/1',
    exported_at: exportedAt,
    run: {
      ...run,
      target: targetLabel(r),
    },
    results: (results ?? [])
      .slice()
      .sort((a, b) => a.position - b.position)
      .map((x) => ({
        n: x.position + 1,
        question: x.question,
        expected: x.expected,
        must_include: x.must_include,
        must_not_include: x.must_not_include,
        status: x.status,
        passed: x.passed,
        answer: x.answer,
        checks: x.checks,
        judge: x.judge,
        reason: x.reason,
        error: x.error,
        metrics: x.metrics,
        kap_job_id: x.job_id,
        workflow_run_id: x.wf_run_id,
        case_id: x.case_id,
        submitted_at: x.submitted_at,
        answered_at: x.answered_at,
        scored_at: x.scored_at,
      })),
  };
}

/** e.g. eval-run_Ask_AI_workflow_Ask_AI_v1_2026-12-02.json */
export const runExportName = (r: EvalRun) =>
  `eval-run_${[r.set_name, targetLabel(r).replace(/ · /g, '_'), (r.finished_at ?? r.created_at).slice(0, 10)].map((s) => s.trim().replace(/[^\w.-]+/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '')).filter(Boolean).join('_')}.json`;

export function targetLabel(r: Pick<EvalRun, 'target_kind' | 'agent_name' | 'agent_id' | 'workflow_id' | 'version'>): string {
  if (r.target_kind === 'workflow') return `${r.agent_name ?? r.workflow_id ?? 'workflow'}${r.version ? ` · ${r.version}` : ''}`;
  return r.agent_name ?? (r.agent_id ?? '').slice(0, 8);
}

export const EVERY_OPTS: [string, number | null][] = [['Not on a schedule', null], ['Every 6 hours', 360], ['Every day', 1440], ['Every week', 10080]];
export const everyL = (m: number | null | undefined) => EVERY_OPTS.find(([, v]) => v === (m ?? null))?.[0] ?? `Every ${Math.round((m ?? 0) / 60)} hours`;

/** "Every day · after new data · below 80% is a regression". */
export function scheduleText(s: Pick<EvalSchedule, 'every_minutes' | 'on_data' | 'min_pass_rate' | 'enabled'>): string {
  const parts = [s.every_minutes ? everyL(s.every_minutes) : '', s.on_data ? 'after new data' : ''].filter(Boolean);
  const when = parts.join(' and ');
  const out = [when.charAt(0).toUpperCase() + when.slice(1)];
  if (s.min_pass_rate != null) out.push(`below ${pct(s.min_pass_rate)} is a regression`);
  if (!s.enabled) out.push('paused');
  return out.join(' · ');
}

/** Pass rates of the finished runs, oldest first (for a trend line). */
export function passTrend(runs: EvalRun[]): number[] {
  return runs
    .filter((r) => r.status === 'succeeded' && r.summary?.pass_rate != null)
    .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at))
    .map((r) => r.summary!.pass_rate!);
}

/** JSON with sorted keys: the platform stores documents as jsonb, which reorders keys. */
export function stableJson(v: unknown): string {
  if (Array.isArray(v)) return '[' + v.map(stableJson).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v as object).sort().map((k) => JSON.stringify(k) + ':' + stableJson((v as Record<string, unknown>)[k])).join(',') + '}';
  return JSON.stringify(v ?? null);
}

/** A draft can be published when a finished evaluation of exactly this configuration reached the minimum pass rate. */
export const WF_GATE_MIN = 0.8;
export interface WfGate {
  ok: boolean;
  text: string;
  run?: EvalRun;
}
export function wfGate(runs: EvalRun[], workflowId: string, version: string, cfg: unknown, min = WF_GATE_MIN): WfGate {
  const mine = runs
    .filter((r) => r.target_kind === 'workflow' && r.workflow_id === workflowId && r.version === version)
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  if (!mine.length) return { ok: false, text: `Not evaluated: run a test set against ${version}` };
  const same = mine.filter((r) => stableJson(r.agent?.cfg) === stableJson(cfg));
  const r = same.find((x) => x.status === 'succeeded');
  if (!same.length) return { ok: false, text: `Changed after the last evaluation of ${version}: evaluate it again`, run: mine[0] };
  if (isActiveRun(same[0])) return { ok: false, text: 'Evaluation running', run: same[0] };
  if (!r) return { ok: false, text: `The last evaluation of ${version} did not finish`, run: same[0] };
  const rate = r.summary?.pass_rate ?? 0;
  if (rate < min) return { ok: false, text: `Pass rate ${pct(rate)} is below ${pct(min)}`, run: r };
  return { ok: true, text: `Passed: ${pct(rate)} of ${r.set_name}`, run: r };
}