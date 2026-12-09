/**
 * AI Confidence Hub (Overview · Answer Evidence · Feedback) and AI Governance ·
 * Policy Library as ScreenModels. Port of the prototype's agentHub
 * `confov` / `evidence` (design-ref-v35/app.js ~3057–3105), the `s.feedback`
 * block (`more()` · fbRows / fbSum / fbFilt) and the empty Policy Library.
 * Pure: data, filters, permissions and callbacks in; model out.
 */
import type { WfFeedbackRec, WfGrounding, WfRunRec } from '@/api/platformWf';
import { relTime } from '@/api/platformLive';
import { callerOf } from '@/features/v35/workflows/wfLive';
import { act, cell, kv } from '@/engine/build';
import type { DsStatus, Row, ScreenModel } from '@/engine/types';
import type { AfTenant, AfTenantKey } from '@/v35/data/agentFactory';
import { ASK_ANSWERS, EVIDENCE_BY_AGENT, FEEDBACK, FEEDBACK_SUMMARY, FEEDBACK_TREND, GUARDRAILS, type FeedbackItem } from '@/v35/data/toolsConfidence';
import type { ResType } from '@/v35/iam';
import type { Policy } from '@/v35/data/policies';

export type ListFilters = Record<string, string>;

export interface ConfCtx {
  t: AfTenantKey;
  tn: string;
  D: AfTenant;
  actor: string;
  can: (perm: string, type: ResType, id?: string) => boolean;
  go: {
    evidence: () => void;
    feedback: () => void;
    agent: (id: string, tab?: string) => void;
    trace: (runId: string) => void;
    session: (msgId: string) => void;
  };
}

/** One answer with its evidence assessment inputs. */
export interface Answer {
  id: string;
  q: string;
  lang: string;
  type: string;
  /** 1 helpful · 0 none · -1 reported incorrect */
  fb: number;
  at: string;
  /** share of statements supported by retrieved evidence (null = not applicable) */
  g: number | null;
  cit: string;
  src: string[];
  pr: string[];
  /** workflow run of the answer (Ask AI) */
  wf: string;
  /** 'Ask AI' or the agent id */
  who: string;
  /** agent job id */
  run: string;
}

const canRead = (c: ConfCtx, a: string) => c.can('agent:read', 'agent', a);
const canUpd = (c: ConfCtx, a: string) => c.can('agent:update', 'agent', a);
const canAppr = (c: ConfCtx, a: string) => c.can('agent:oversee', 'agent', a);

/** Ask AI answers (SCEAI, readable with Composer Agent) and agent job answers the viewer may review. */
export function answersOf(c: ConfCtx): Answer[] {
  const ask = canRead(c, 'Composer Agent')
    ? (ASK_ANSWERS[c.t] || []).map(([id, q, lang, type, fb, at, g, cit, src, pr, wf]): Answer => ({ id, q, lang, type, fb, at, g, cit, src, pr, wf, who: 'Ask AI', run: '' }))
    : [];
  const jobs = c.D.runs
    .filter((r) => r.st !== 'Running' && canRead(c, r.agent) && (r.caller === c.actor || canUpd(c, r.agent) || canAppr(c, r.agent)))
    .map((r): Answer => {
      const bad = (r.guards || []).filter((x) => /Refused|Failed|Triggered/.test(x[1]));
      const ev = (r.evid || []).map((e) => `${e[0]} · ${e[1]}`);
      const failed = r.st === 'Failed';
      return {
        id: r.id, q: r.q, lang: r.lang, type: failed ? 'Failed' : 'Agent answer', fb: 0, at: r.at,
        g: failed ? null : bad.length ? 0.55 : 0.9,
        cit: failed ? '—' : ev.length ? `${ev.length} of ${ev.length}` : '0',
        src: ev,
        pr: (failed ? [`No answer: ${r.reason || 'execution failed'}`] : []).concat(bad.map((x) => `${x[0]} · ${x[1]}`)),
        wf: '', who: r.agent, run: r.id,
      };
    });
  return ask.concat(jobs);
}

/** Evidence assessment (prototype `assess`). */
export function assess(a: Pick<Answer, 'type' | 'pr' | 'g'>): [DsStatus, string] {
  if (a.type === 'Refusal' || a.type === 'General chat' || a.type === 'Failed') return a.pr.length ? ['hold', 'Review'] : ['draft', 'No evidence needed'];
  if (a.pr.length) return ['rejected', 'Flagged'];
  return (a.g ?? 0) >= 0.85 ? ['approved', 'Supported'] : ['hold', 'Partly supported'];
}

const pctL = (g: number | null) => (g == null ? '—' : `${Math.round(g * 100)}%`);
export const ANSWER_COLS = ['Answer', 'Answered by', 'Grounding', 'Citations', 'Detected problems', 'Assessment', 'When'];

function ansRow(c: ConfCtx, a: Answer): Row {
  const trace = a.run || a.wf;
  return {
    key: `an:${a.id}`,
    cells: [
      cell(a.q, { sub: `${a.id} · ${a.lang}` }),
      cell(a.who),
      cell(pctL(a.g)),
      cell(a.cit),
      cell(a.pr.length ? a.pr[0] + (a.pr.length > 1 ? ` +${a.pr.length - 1}` : '') : 'None'),
      cell('', { p: assess(a) }),
      cell(a.at),
    ],
    kv: kv([
      ['Answered by', a.who],
      ['Answer type', a.type],
      ['Grounding', a.g == null ? 'Not applicable' : `${Math.round(a.g * 100)}% of statements supported by retrieved evidence`],
      ['Citation coverage', a.cit],
      ['User feedback', a.fb > 0 ? 'Helpful' : a.fb < 0 ? 'Reported as incorrect' : 'None'],
      ['Assessment', assess(a)[1]],
    ]),
    keepKv: true,
    lists: [
      { title: 'Supporting sources', items: a.src.map((x) => ({ a: x.split(' · ')[0], b: x.split(' · ').slice(1).join(' · ') || 'Cited', c: '' })), empty: 'No sources retrieved' },
      { title: 'Detected problems', items: a.pr.map((x) => ({ a: x, b: '', c: '' })), empty: 'None' },
    ],
    acts: [...(a.who === 'Ask AI' ? [act('Open session', () => c.go.session(a.id))] : []), ...(trace ? [act('Open trace', () => c.go.trace(trace))] : [])],
  };
}

/** Citation coverage across answers that need evidence: "x of y" summed. */
export function citationCoverage(A: Answer[]): number {
  const cc = A.filter((a) => a.g != null).map((a) => /^(\d+) of (\d+)$/.exec(a.cit)).filter((m): m is RegExpExecArray => !!m).map((m) => [+m[1], +m[2]]);
  return cc.length ? Math.round((cc.reduce((x, y) => x + y[0], 0) / Math.max(1, cc.reduce((x, y) => x + y[1], 0))) * 100) : 0;
}

// ============================================================ Overview

export function confovScreen(c: ConfCtx): ScreenModel {
  const A = answersOf(c);
  const needEv = A.filter((a) => a.g != null);
  const sup = needEv.filter((a) => assess(a)[1] === 'Supported').length;
  const flg = A.filter((a) => ['Flagged', 'Review'].includes(assess(a)[1]));
  const pos = A.filter((a) => a.fb > 0).length;
  const neg = A.filter((a) => a.fb < 0).length;
  const BYA = EVIDENCE_BY_AGENT[c.t]
    ? EVIDENCE_BY_AGENT[c.t]!.filter((r) => canRead(c, r[0]))
    : c.D.agents.filter((a) => canRead(c, a.id) && a.vers.some((v) => v.st === 'Published')).map((a): [string, string, string, string, string] => [a.id, String(a.m[0] || 0), a.m[1] ? `${a.m[1]}%` : '—', '—', '0']);
  const TR = FEEDBACK_TREND[c.t] || [['This week', pos, neg] as [string, number, number]];
  return {
    head: { title: 'AI Confidence Hub' },
    sections: [
      {
        stats: [
          { k: 'Grounded answers', v: needEv.length ? `${Math.round((sup / needEv.length) * 100)}%` : '—', c: 'var(--success)' },
          { k: 'Citation coverage', v: `${citationCoverage(A)}%`, c: 'var(--teal)' },
          { k: 'Flagged answers', v: String(flg.length), c: 'var(--danger)' },
          { k: 'Helpful', v: String(pos), c: 'var(--success)' },
          { k: 'Reported incorrect', v: String(neg), c: 'var(--warning)' },
        ],
      },
      { title: 'Answers that need attention', sacts: [act('Open Answer Evidence', c.go.evidence)], empty: 'No flagged answers.', cols: ANSWER_COLS, rows: flg.slice(0, 5).map((a) => ansRow(c, a)) },
      {
        title: 'Evidence quality by agent · last 7 days',
        empty: 'No published agents you can read.',
        cols: ['Agent', 'Answers', 'Grounded', 'Citation coverage', 'Figure mismatches'],
        mode: 'inline',
        rows: BYA.map((r): Row => ({ key: `ba:${r[0]}`, cells: [cell(r[0], { m: true }), cell(r[1]), cell(r[2]), cell(r[3]), cell(r[4])], acts: [act('Open agent', () => c.go.agent(r[0], 'metrics'))], onClick: () => c.go.agent(r[0], 'metrics') })),
      },
      {
        title: 'User feedback trend',
        sacts: [act('Open Feedback', c.go.feedback)],
        cols: ['Day', 'Helpful', 'Reported incorrect', 'Negative rate'],
        mode: 'inline',
        rows: TR.map((r): Row => ({ key: `ft:${r[0]}`, cells: [cell(r[0]), cell(String(r[1])), cell(String(r[2])), cell(r[1] + r[2] ? `${Math.round((r[2] / (r[1] + r[2])) * 1000) / 10}%` : '—')] })),
      },
    ],
  };
}

// ============================================================ Answer Evidence

export const ASSESSMENTS = ['All assessments', 'Supported', 'Partly supported', 'Flagged', 'Review', 'No evidence needed'];

export function evidenceScreen(c: ConfCtx, F: ListFilters, setF: (f: ListFilters) => void): ScreenModel {
  const A = answersOf(c);
  const whoO = ['All sources', ...new Set(A.map((a) => a.who))];
  const who = F.who && whoO.includes(F.who) ? F.who : whoO[0];
  const as = F.as && ASSESSMENTS.includes(F.as) ? F.as : ASSESSMENTS[0];
  const vis = A.filter((a) => (!F.q || `${a.id} ${a.q}`.toLowerCase().includes(F.q.toLowerCase())) && (who === whoO[0] || a.who === who) && (as === ASSESSMENTS[0] || assess(a)[1] === as));
  const chips = [
    ...(F.q ? [{ l: `Search: ${F.q}`, x: () => setF({ ...F, q: '' }) }] : []),
    ...(who !== whoO[0] ? [{ l: `Answered by: ${who}`, x: () => setF({ ...F, who: whoO[0] }) }] : []),
    ...(as !== ASSESSMENTS[0] ? [{ l: `Assessment: ${as}`, x: () => setF({ ...F, as: ASSESSMENTS[0] }) }] : []),
  ];
  return {
    head: { title: 'Answer Evidence' },
    filters: {
      q: F.q ?? '', qLabel: 'Search', qPlaceholder: 'Question or answer ID', setQ: (q) => setF({ ...F, q }),
      main: [
        { label: 'Answered by', value: who, options: whoO, onChange: (v) => setF({ ...F, who: v }) },
        { label: 'Assessment', value: as, options: ASSESSMENTS, onChange: (v) => setF({ ...F, as: v }) },
      ],
      chips, clear: () => setF({}), count: `${vis.length} of ${A.length} answers`,
    },
    sections: [{ empty: 'No answers match.', cols: ANSWER_COLS, rows: vis.map((a) => ansRow(c, a)) }],
  };
}

// ============================================================ Feedback

export const FB_STATUS = ['Open', 'Any status', 'New', 'Triaged', 'Resolved'];

export function feedbackScreen(c: Pick<ConfCtx, 't' | 'tn' | 'go'>, F: ListFilters, setF: (f: ListFilters) => void): ScreenModel {
  const all: FeedbackItem[] = FEEDBACK[c.t] || [];
  const head = { title: 'Feedback' };
  if (!all.length) return { head, sections: [{ empty: `No feedback in ${c.tn}. Nothing has been added yet.`, cols: [], rows: [] }] };
  const RS = ['Any reason', ...new Set(all.map((f) => f.reason))];
  const TY = ['Any answer type', ...new Set(all.map((f) => f.type))];
  const LG = ['Any language', 'English', 'Arabic'];
  const pick = (k: string, opts: string[]) => (F[k] && opts.includes(F[k]) ? F[k] : opts[0]);
  const st = pick('st', FB_STATUS), rs = pick('rs', RS), ty = pick('ty', TY), lg = pick('lg', LG);
  const rows = all.filter(
    (f) =>
      (!F.q || `${f.id} ${f.q} ${f.cmt}`.toLowerCase().includes(F.q.toLowerCase())) &&
      (st === 'Any status' || (st === 'Open' ? f.pl !== 'Resolved' : f.pl === st)) &&
      (rs === RS[0] || f.reason === rs) &&
      (ty === TY[0] || f.type === ty) &&
      (lg === LG[0] || f.lang === lg),
  );
  const chips = [
    ...(F.q ? [{ l: `Search: ${F.q}`, x: () => setF({ ...F, q: '' }) }] : []),
    ...(st !== 'Open' ? [{ l: `Status: ${st}`, x: () => setF({ ...F, st: 'Open' }) }] : []),
    ...(rs !== RS[0] ? [{ l: `Reason: ${rs}`, x: () => setF({ ...F, rs: RS[0] }) }] : []),
    ...(ty !== TY[0] ? [{ l: `Answer type: ${ty}`, x: () => setF({ ...F, ty: TY[0] }) }] : []),
    ...(lg !== LG[0] ? [{ l: `Language: ${lg}`, x: () => setF({ ...F, lg: LG[0] }) }] : []),
  ];
  return {
    head,
    filters: {
      q: F.q ?? '', qLabel: 'Search', qPlaceholder: 'Question, message ID or comment', setQ: (q) => setF({ ...F, q }),
      main: [
        { label: 'Status', value: st, options: FB_STATUS, onChange: (v) => setF({ ...F, st: v }) },
        { label: 'Reason', value: rs, options: RS, onChange: (v) => setF({ ...F, rs: v }) },
        { label: 'Answer type', value: ty, options: TY, onChange: (v) => setF({ ...F, ty: v }) },
        { label: 'Language', value: lg, options: LG, onChange: (v) => setF({ ...F, lg: v }) },
      ],
      chips,
      clear: () => setF({}),
      count: `${rows.length} of ${all.length} negative feedback items`,
    },
    sections: [
      { stats: (FEEDBACK_SUMMARY[c.t] || []).map(([k, v, col]) => ({ k, v, c: col })) },
      {
        empty: 'No feedback matches the filters.',
        cols: ['Message', 'Question', 'Answer type', 'Reason', 'User comment', 'Status', 'When'],
        mode: 'inline',
        rows: rows.map((f): Row => ({
          key: `fb:${f.id}`,
          cells: [cell(f.id, { m: true }), cell(f.q, { sub: f.lang }), cell(f.type), cell(f.reason), cell(f.cmt), cell('', { p: [f.p, f.pl] }), cell(f.when)],
          acts: [act('Open', () => c.go.session(f.id))],
          onClick: () => c.go.session(f.id),
        })),
      },
    ],
  };
}

// ============================================================ Feedback · live tenant (platform API)

export const FB_RATING = ['Any rating', 'Not useful (1–2)', 'Mixed (3)', 'Useful (4–5)'];

export interface FeedbackLive {
  items: WfFeedbackRec[] | undefined;
  loading: boolean;
  error: string | null;
  now: number;
  /** the run's page in Agent Workflows */
  openRun: (workflowId: string, runId: string) => void;
}

const ratingBand = (r: number) => (r >= 4 ? FB_RATING[3] : r === 3 ? FB_RATING[2] : FB_RATING[1]);

/** Feedback of a live tenant: every rating the applications' users gave a workflow answer (Ask AI: "Was this answer useful?"),
 * newest first, from the platform's `GET …/workflow-runs/feedback`. Open goes to the run. */
export function feedbackLiveScreen(c: Pick<ConfCtx, 'tn'>, L: FeedbackLive, F: ListFilters, setF: (f: ListFilters) => void): ScreenModel {
  const head = { title: 'Feedback' };
  if (L.error) return { head, sections: [{ callout: `Could not load the feedback: ${L.error}` }] };
  if (!L.items) return { head, sections: [{ loading: true, cols: [], rows: [] }] };
  const all = L.items;
  if (!all.length) return { head, sections: [{ empty: `No feedback in ${c.tn} yet. Ratings users give in Ask AI ("Was this answer useful?") appear here, with the run that produced the answer.`, cols: [], rows: [] }] };
  const WF = ['Any workflow', ...new Set(all.map((f) => f.workflow_name || f.workflow_id))];
  const SRC = ['Any source', ...new Set(all.map((f) => f.source || 'unknown'))];
  const pick = (k: string, opts: string[]) => (F[k] && opts.includes(F[k]) ? F[k] : opts[0]);
  const rt = pick('rt', FB_RATING), wf = pick('wf', WF), src = pick('src', SRC);
  const rows = all.filter(
    (f) =>
      (!F.q || `${f.input} ${f.question ?? ''} ${f.comment ?? ''} ${f.meta?.message_id ?? ''}`.toLowerCase().includes(F.q.toLowerCase())) &&
      (rt === FB_RATING[0] || ratingBand(f.rating) === rt) &&
      (wf === WF[0] || (f.workflow_name || f.workflow_id) === wf) &&
      (src === SRC[0] || (f.source || 'unknown') === src),
  );
  const neg = all.filter((f) => f.rating <= 2).length, pos = all.filter((f) => f.rating >= 4).length;
  const avg = all.reduce((s, f) => s + f.rating, 0) / all.length;
  const chips = [
    ...(F.q ? [{ l: `Search: ${F.q}`, x: () => setF({ ...F, q: '' }) }] : []),
    ...(rt !== FB_RATING[0] ? [{ l: `Rating: ${rt}`, x: () => setF({ ...F, rt: FB_RATING[0] }) }] : []),
    ...(wf !== WF[0] ? [{ l: `Workflow: ${wf}`, x: () => setF({ ...F, wf: WF[0] }) }] : []),
    ...(src !== SRC[0] ? [{ l: `Source: ${src}`, x: () => setF({ ...F, src: SRC[0] }) }] : []),
  ];
  return {
    head,
    filters: {
      q: F.q ?? '', qLabel: 'Search', qPlaceholder: 'Question, comment or message ID', setQ: (q) => setF({ ...F, q }),
      main: [
        { label: 'Rating', value: rt, options: FB_RATING, onChange: (v) => setF({ ...F, rt: v }) },
        { label: 'Workflow', value: wf, options: WF, onChange: (v) => setF({ ...F, wf: v }) },
        { label: 'Source', value: src, options: SRC, onChange: (v) => setF({ ...F, src: v }) },
      ],
      chips,
      clear: () => setF({}),
      count: `${rows.length} of ${all.length} ratings`,
    },
    sections: [
      {
        empty: 'No feedback matches the filters.',
        note: `${all.length} ratings, ${neg} not useful (1–2), ${pos} useful (4–5), average ${avg.toFixed(1)} / 5. Newest first. Click a rating for the answer it rates; Open run shows every step of the run that produced it.`,
        cols: ['Rating', 'Question', 'User comment', 'Workflow', 'Source', 'When'],
        rows: rows.map((f): Row => ({
          key: `fb:${f.id}`,
          cells: [
            cell(`${f.rating} / 5`, { p: [f.rating >= 4 ? 'approved' : f.rating <= 2 ? 'rejected' : 'hold', f.rating >= 4 ? `${f.rating} / 5 · Useful` : f.rating <= 2 ? `${f.rating} / 5 · Not useful` : `${f.rating} / 5 · Mixed`] }),
            cell(trunc(f.input, 90), { sub: f.question && f.question !== f.input ? `Rewritten: ${trunc(f.question, 80)}` : undefined }),
            cell(f.comment ? trunc(f.comment, 90) : '—'),
            cell(f.workflow_name || f.workflow_id, { sub: f.version }),
            cell(f.source || 'unknown', { sub: f.meta?.message_id ? `Message ${f.meta.message_id}` : undefined }),
            cell(relTime(f.created_at, L.now), { tip: f.created_at }),
          ],
          kv: kv([
            ['Rating', `${f.rating} / 5`],
            ['User comment', f.comment],
            ['Question', f.input],
            f.question && f.question !== f.input ? ['Rewritten question', f.question] : null,
            ['Answer', f.answer],
            ['Workflow', `${f.workflow_name || f.workflow_id} · ${f.version}`],
            ['Run', f.run_id, true],
            ['Run status', f.run_status],
            ['Source', f.source || 'unknown'],
            f.meta?.message_id ? ['Message', String(f.meta.message_id), true] : null,
            f.meta?.session_id ? ['Conversation', String(f.meta.session_id), true] : null,
            ['When', f.created_at],
          ]),
          keepKv: true,
          acts: [act('Open run', () => L.openRun(f.workflow_id, f.run_id), 'primary')],
        })),
      },
    ],
  };
}

function trunc(s: string, n: number): string {
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
}

// ============================================================ Overview and Answer Evidence · live tenant (platform runs)

/** The runs of a live tenant, read from the platform (`GET …/workflow-runs`): each finished run carries its
 * grounding record, measured in code when it succeeded, and the latest rating its user gave. */
export interface RunsLive {
  runs: WfRunRec[] | undefined;
  loading: boolean;
  error: string | null;
  now: number;
  openRun: (workflowId: string, runId: string) => void;
}

export const GROUNDING_PILL: Record<WfGrounding['assessment'], [DsStatus, string]> = {
  supported: ['approved', 'Supported'],
  partly: ['hold', 'Partly supported'],
  flagged: ['rejected', 'Flagged'],
  none: ['draft', 'No evidence needed'],
};
export const LIVE_ASSESSMENTS = ['All assessments', 'Supported', 'Partly supported', 'Flagged', 'No evidence needed', 'Failed', 'Not measured'];

/** The assessment of a finished run: its grounding record, or why there is none. */
export function runAssessment(r: WfRunRec): [DsStatus, string] {
  if (r.status === 'failed' || r.status === 'cancelled') return ['rejected', 'Failed'];
  if (r.grounding) return GROUNDING_PILL[r.grounding.assessment];
  return ['draft', 'Not measured'];
}

const pct = (x: number | null | undefined) => (x == null ? '—' : `${Math.round(x * 100)}%`);
const finished = (r: WfRunRec) => r.status === 'succeeded' || r.status === 'failed' || r.status === 'cancelled';

export const LIVE_ANSWER_COLS = ['Answer', 'Workflow', 'Figures found', 'Sources', 'Detected problems', 'Assessment', 'When'];

function liveAnsRow(L: RunsLive, r: WfRunRec): Row {
  const g = r.grounding;
  const problems = g?.problems ?? (r.status === 'failed' ? [r.error || 'The run failed'] : []);
  const wf = r.workflow_name || r.workflow_id;
  return {
    key: `lr:${r.id}`,
    cells: [
      cell(trunc(r.question || r.input, 90), { sub: `${callerOf(r)}${r.rating != null ? ` · rated ${r.rating} / 5` : ''}` }),
      cell(wf, { sub: r.version }),
      cell(g ? (g.figures ? `${g.found} of ${g.figures}` : 'No figures') : '—', { sub: g?.score != null ? pct(g.score) : undefined }),
      cell(g ? (g.indicators ? `${g.sourced} of ${g.indicators}` : '—') : '—', { sub: g?.coverage != null ? pct(g.coverage) : undefined }),
      cell(problems.length ? trunc(problems[0], 80) + (problems.length > 1 ? ` +${problems.length - 1}` : '') : 'None'),
      cell('', { p: runAssessment(r) }),
      cell(relTime(r.created_at, L.now), { tip: r.created_at }),
    ],
    kv: kv([
      ['Question', r.input],
      r.question && r.question !== r.input ? ['Rewritten question', r.question] : null,
      ['Answer', r.answer],
      ['Workflow', `${wf} · ${r.version}`],
      ['Started by', callerOf(r)],
      ['Assessment', runAssessment(r)[1]],
      g ? ['Figures', g.figures ? `${g.found} of ${g.figures} in the question or the steps' results` : 'The answer states no figures'] : null,
      g?.unsupported.length ? ['Figures not in the source data', g.unsupported.join(', ')] : null,
      g ? ['Sources', g.indicators ? `${g.sourced} of ${g.indicators} indicators used carry a source` : 'The answer uses no indicator of the facts'] : null,
      g?.unsourced.length ? ['Indicators without a source', g.unsourced.join(', ')] : null,
      ['Detected problems', problems.join('\n') || 'None'],
      r.rating != null ? ['User rating', `${r.rating} / 5`] : null,
      ['Run', r.id, true],
      ['When', r.created_at],
    ]),
    keepKv: true,
    acts: [act('Open run', () => L.openRun(r.workflow_id, r.id), 'primary')],
  };
}

/** Answer Evidence of a live tenant: every finished run with its grounding; Open run goes to the run. */
export function evidenceLiveScreen(c: Pick<ConfCtx, 'tn'>, L: RunsLive, F: ListFilters, setF: (f: ListFilters) => void): ScreenModel {
  const head = { title: 'Answer Evidence' };
  if (L.error) return { head, sections: [{ callout: `Could not load the runs: ${L.error}` }] };
  if (!L.runs) return { head, sections: [{ loading: true, cols: [], rows: [] }] };
  const A = L.runs.filter(finished);
  if (!A.length) return { head, sections: [{ empty: `No finished runs in ${c.tn} yet. Every answer a workflow produces is measured here: its figures against the steps' results, its indicators' sources, the checks and the fallback.`, cols: [], rows: [] }] };
  const WF = ['Any workflow', ...new Set(A.map((r) => r.workflow_name || r.workflow_id))];
  const pick = (k: string, opts: string[]) => (F[k] && opts.includes(F[k]) ? F[k] : opts[0]);
  const as = pick('as', LIVE_ASSESSMENTS), wf = pick('wf', WF);
  const vis = A.filter(
    (r) =>
      (!F.q || `${r.input} ${r.question ?? ''} ${r.answer ?? ''} ${r.id}`.toLowerCase().includes(F.q.toLowerCase())) &&
      (as === LIVE_ASSESSMENTS[0] || runAssessment(r)[1] === as) &&
      (wf === WF[0] || (r.workflow_name || r.workflow_id) === wf),
  );
  const chips = [
    ...(F.q ? [{ l: `Search: ${F.q}`, x: () => setF({ ...F, q: '' }) }] : []),
    ...(as !== LIVE_ASSESSMENTS[0] ? [{ l: `Assessment: ${as}`, x: () => setF({ ...F, as: LIVE_ASSESSMENTS[0] }) }] : []),
    ...(wf !== WF[0] ? [{ l: `Workflow: ${wf}`, x: () => setF({ ...F, wf: WF[0] }) }] : []),
  ];
  return {
    head,
    filters: {
      q: F.q ?? '', qLabel: 'Search', qPlaceholder: 'Question, answer or run ID', setQ: (q) => setF({ ...F, q }),
      main: [
        { label: 'Assessment', value: as, options: LIVE_ASSESSMENTS, onChange: (v) => setF({ ...F, as: v }) },
        { label: 'Workflow', value: wf, options: WF, onChange: (v) => setF({ ...F, wf: v }) },
      ],
      chips, clear: () => setF({}), count: `${vis.length} of ${A.length} answers`,
    },
    sections: [{
      empty: 'No answers match.',
      note: 'Measured in code when each run ended, without a model call: every figure of the answer is looked for in the question and the steps’ results; every indicator the answer uses must carry a source; a failed check, the fallback or the wrong language flag the answer.',
      cols: LIVE_ANSWER_COLS,
      rows: vis.map((r) => liveAnsRow(L, r)),
    }],
  };
}

/** The Overview's figures of a live tenant: rates over the finished runs with a grounding record. */
export function liveSummary(runs: WfRunRec[]) {
  const A = runs.filter(finished);
  const G = A.filter((r) => r.grounding);
  const withFigures = G.filter((r) => r.grounding!.figures > 0);
  const grounded = withFigures.filter((r) => r.grounding!.assessment === 'supported' || r.grounding!.assessment === 'partly').length;
  const ind = G.reduce((s, r) => s + r.grounding!.indicators, 0);
  const sourced = G.reduce((s, r) => s + r.grounding!.sourced, 0);
  const flagged = A.filter((r) => runAssessment(r)[1] === 'Flagged' || runAssessment(r)[1] === 'Failed');
  const rated = A.filter((r) => r.rating != null);
  return {
    answers: A.length,
    measured: G.length,
    grounded: withFigures.length ? grounded / withFigures.length : null,
    coverage: ind ? sourced / ind : null,
    flagged,
    useful: rated.filter((r) => r.rating! >= 4).length,
    notUseful: rated.filter((r) => r.rating! <= 2).length,
  };
}

/** AI Confidence Hub · Overview of a live tenant. */
export function confovLiveScreen(c: Pick<ConfCtx, 'tn' | 'go'>, L: RunsLive): ScreenModel {
  const head = { title: 'AI Confidence Hub' };
  if (L.error) return { head, sections: [{ callout: `Could not load the runs: ${L.error}` }] };
  if (!L.runs) return { head, sections: [{ loading: true, cols: [], rows: [] }] };
  const s = liveSummary(L.runs);
  if (!s.answers) return { head, sections: [{ empty: `No finished runs in ${c.tn} yet.`, cols: [], rows: [] }] };
  const byWf = new Map<string, WfRunRec[]>();
  for (const r of L.runs.filter(finished)) byWf.set(r.workflow_name || r.workflow_id, [...(byWf.get(r.workflow_name || r.workflow_id) ?? []), r]);
  const week = [...Array(7)].map((_, i) => {
    const d = new Date(L.now - (6 - i) * 86_400_000);
    return { key: d.toISOString().slice(0, 10), label: i === 6 ? 'Today' : d.toLocaleDateString('en-GB', { weekday: 'short' }) };
  });
  return {
    head,
    sections: [
      {
        stats: [
          { k: 'Grounded answers', v: pct(s.grounded), c: 'var(--success)', sub: `${s.measured} of ${s.answers} answers measured` },
          { k: 'Sources on indicators', v: pct(s.coverage), c: 'var(--teal)' },
          { k: 'Flagged answers', v: String(s.flagged.length), c: 'var(--danger)' },
          { k: 'Useful', v: String(s.useful), c: 'var(--success)', sub: 'rated 4–5' },
          { k: 'Not useful', v: String(s.notUseful), c: 'var(--warning)', sub: 'rated 1–2' },
        ],
      },
      {
        title: 'Answers that need attention',
        sacts: [act('Open Answer Evidence', c.go.evidence)],
        empty: 'No flagged answers.',
        cols: LIVE_ANSWER_COLS,
        rows: s.flagged.slice(0, 5).map((r) => liveAnsRow(L, r)),
      },
      {
        title: 'Evidence quality by workflow',
        cols: ['Workflow', 'Answers', 'Grounded', 'Sources on indicators', 'Flagged'],
        mode: 'inline',
        rows: [...byWf.entries()].map(([name, rs]): Row => {
          const x = liveSummary(rs);
          return { key: `bw:${name}`, cells: [cell(name), cell(String(x.answers)), cell(pct(x.grounded)), cell(pct(x.coverage)), cell(String(x.flagged.length))] };
        }),
      },
      {
        title: 'User feedback trend · last 7 days',
        sacts: [act('Open Feedback', c.go.feedback)],
        cols: ['Day', 'Useful', 'Not useful', 'Negative rate'],
        mode: 'inline',
        rows: week.map(({ key, label }): Row => {
          const rs = L.runs!.filter((r) => r.rating != null && r.created_at.slice(0, 10) === key);
          const up = rs.filter((r) => r.rating! >= 4).length, down = rs.filter((r) => r.rating! <= 2).length;
          return { key: `ft:${key}`, cells: [cell(label), cell(String(up)), cell(String(down)), cell(up + down ? `${Math.round((down / (up + down)) * 1000) / 10}%` : '—')] };
        }),
      },
    ],
  };
}

// ============================================================ Policy Library (empty in v35)

export interface PolicyActions {
  create: () => void;
  edit: (p: Policy) => void;
  toggle: (p: Policy) => void;
  remove: (p: Policy) => void;
}

const POLICY_AGO = (at: number) => {
  const d = Math.floor((Date.now() - at) / 86_400_000);
  return d < 1 ? 'Today' : d === 1 ? 'Yesterday' : `${d} d ago`;
};

/**
 * Policy Library: the tenant's policies, which prompt templates add to agents'
 * system prompts. `acts` is null when the viewer may only read.
 */
export function policiesScreen(tn: string, isDefault: boolean, policies: Policy[] = [], acts: PolicyActions | null = null): ScreenModel {
  const active = policies.filter((p) => p.status === 'Active').length;
  return {
    head: {
      title: 'Policy Library',
      ...(acts && !isDefault ? { add: act('Create policy', acts.create, 'primary') } : {}),
      ...(policies.length ? { stats: [{ k: 'Policies', v: String(policies.length), c: 'var(--text-strong)' }, { k: 'Active', v: String(active), c: 'var(--success-fg)' }, { k: 'Draft', v: String(policies.length - active), c: 'var(--text-muted)' }] } : {}),
    },
    sections: [
      {
        title: policies.length ? 'Policies' : undefined,
        note: policies.length ? 'Active policies are offered as blocks in the agent prompt builder and added by its templates. A draft is not offered.' : undefined,
        empty: `No policies in ${tn}. ${isDefault ? 'The system tenant holds no business data or workloads.' : 'Create one to offer it in agent prompts.'}`,
        cols: ['Policy', 'Category', 'Status', 'Updated'],
        rows: policies.map((p): Row => ({
          key: `pol:${p.id}`,
          cells: [cell(p.name, { sub: p.text.length > 90 ? p.text.slice(0, 88) + '…' : p.text }), cell(p.category), cell('', { p: p.status === 'Active' ? ['approved', 'Active'] : ['draft', 'Draft'] }), cell(POLICY_AGO(p.updated), { sub: p.by })],
          kv: kv([['Instruction', p.text], ['Category', p.category], ['Status', p.status], ['Updated by', p.by], ['Policy id', p.id, true]]),
          keepKv: true,
          acts: acts ? [act('Edit', () => acts.edit(p)), act(p.status === 'Active' ? 'Set to draft' : 'Activate', () => acts.toggle(p)), act('Delete', () => acts.remove(p), 'danger')] : [],
        })),
      },
      {
        title: 'Platform guardrails',
        note: 'Automatic checks on questions and answers, run by the platform rather than written into prompts. Sample list from the design: not read from KAP.',
        cols: ['Guardrail', 'What it does'],
        mode: 'inline',
        rows: GUARDRAILS.map(([n, d]): Row => ({ key: `gr:${n}`, cells: [cell(n, { m: true }), cell(d)] })),
      },
    ],
  };
}
