/**
 * One workflow run (live tenant, platform API) as a ScreenModel: the request
 * and the answer, a step per graph node in the order they ran (input, output,
 * note, KAP trace), and the decision for a step that waits for a person.
 */
import { act, cell, fr } from '@/engine/build';
import type { Row, ScreenModel, Section } from '@/engine/types';
import type { WfRunRec, WfRunStep } from '@/api/platformWf';
import { relTime } from '@/features/v35/agents/fromKap';
import { friendlyError } from '@/lib/friendlyError';
import { KL } from './model';
import { stP } from './logic';
import { callerOf, fmtDur, isActiveWfRun, runSt, stepSt } from './wfLive';

export interface WfRunCtx {
  run: WfRunRec | undefined;
  loading: boolean;
  error: string | null;
  missing: boolean;
  now: number;
  /** may decide human steps and cancel runs */
  canExec: boolean;
  go: { workflow: () => void; trace: (jobId: string) => void; replay: () => void };
  a: { approve: (s: WfRunStep) => void; reject: (s: WfRunStep) => void; cancel: () => void; addCase?: () => void };
}

const STEP_P: Record<WfRunStep['status'], ReturnType<typeof stP>> = {
  pending: ['draft', 'Pending'],
  running: ['submitted', 'Running'],
  waiting: ['hold', 'Waiting for review'],
  done: ['approved', 'Succeeded'],
  failed: ['rejected', 'Failed'],
  skipped: ['draft', 'Skipped'],
};

/**
 * Why a run stopped, first on the page: the step where it stopped, the reason in
 * plain words, and what to change.
 */
function whyStopped(r: WfRunRec, steps: WfRunStep[], c: WfRunCtx): Section {
  const failed = steps.find((s) => s.status === 'failed');
  const cut = steps.filter((s) => s.seq != null && (s.status === 'running' || s.status === 'pending')).sort((a, b) => a.seq! - b.seq!)[0];
  const at = failed ?? cut;
  const raw = r.error || failed?.note || (r.status === 'cancelled' ? 'The run was cancelled.' : 'No reason was given.');
  const timeLimit = /time limit|timed? ?out/i.test(raw);
  const where = at ? `Stopped at ${at.label}${at.kind ? ` (${(KL[at.kind] ?? at.kind).toLowerCase()})` : ''}. ` : '';
  const what = r.status === 'cancelled' ? 'The run was cancelled.' : friendlyError(raw).split('\nDetails:')[0];
  const next = timeLimit
    ? 'Open the workflow, then raise Max duration (click an empty spot of the canvas for the workflow settings) or the agent step’s timeout. Check in the Playground how long the agent takes on its own.'
    : failed?.job_id
      ? 'Open the step’s trace to see what the agent did.'
      : '';
  return {
    title: r.status === 'cancelled' ? 'Run cancelled' : 'Why the run failed',
    form: true,
    sacts: [act('Open workflow', c.go.workflow, 'primary'), ...(failed?.job_id ? [act('Open trace', () => c.go.trace(failed.job_id!))] : [])],
    rows: [fr('What happened', where + what, raw !== what ? raw : ''), ...(next ? [fr('What to do', next)] : [])],
  };
}

const GROUNDING_LABEL = { supported: 'Supported', partly: 'Partly supported', flagged: 'Flagged', none: 'No evidence needed' };
const ms = (a: string | null, b: string | null) => (a && b ? Math.max(0, Date.parse(b) - Date.parse(a)) : null);
const trunc = (s: string, n = 120) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

export function wfRunScreen(c: WfRunCtx, title: string): ScreenModel {
  const r = c.run;
  if (c.missing) return { head: { title }, sections: [{ callout: 'Workflows are not available on this environment yet. Ask the platform team to enable them.' }] };
  if (!r) return { head: { title, acts: [act('Back to workflow', c.go.workflow)] }, sections: [{ callout: c.error ? `Could not load the run: ${c.error}` : c.loading ? 'Loading the run…' : 'No such run.' }] };
  const steps = r.steps ?? [];
  const ran = steps.filter((s) => s.seq != null).sort((a, b) => a.seq! - b.seq!);
  const notRun = steps.filter((s) => s.seq == null);
  const waiting = steps.filter((s) => s.status === 'waiting');
  const active = isActiveWfRun(r);
  const sections: Section[] = [];
  for (const s of waiting)
    sections.push({
      title: `Waiting for a person · ${s.label}`,
      note: s.kind === 'fallback' ? 'The workflow could not answer on its own. Write the answer to return, or reject.' : 'Check the answer below. Approve it as it is or edited, or reject it.',
      sacts: c.canExec ? [act('Approve', () => c.a.approve(s), 'primary'), act('Reject', () => c.a.reject(s))] : [],
      form: true,
      rows: [fr('Answer to review', s.input || '—', s.note || '')],
    });
  if (r.status === 'failed' || r.status === 'cancelled') sections.push(whyStopped(r, steps, c));
  const app = r.trigger === 'app' ? callerOf(r) : '';
  const o = r.outcome;
  sections.push({
    form: true,
    title: 'Run',
    rows: [
      fr('Request', r.input),
      ...(r.context ? [fr('Conversation so far', r.context, 'Sent with the request; the router, the agents and the checks read it')] : []),
      fr('Answer', r.answer || (active ? 'Not answered yet' : '—'), r.fallback_used ? 'Produced by the fallback' : ''),
      ...(o && r.status === 'succeeded'
        ? [fr('Answered by', o.by.join(', ') || '—', o.verified === true ? 'Every check passed' : o.verified === false ? 'A check failed' : 'No check ran on this path')]
        : []),
      ...(r.grounding
        ? [fr('Grounding', GROUNDING_LABEL[r.grounding.assessment] + (r.grounding.figures ? ` · ${r.grounding.found} of ${r.grounding.figures} figures in the source data` : '') + (r.grounding.indicators ? ` · ${r.grounding.sourced} of ${r.grounding.indicators} indicators with a source` : ''),
            r.grounding.problems.join('; ') || 'Measured in code when the run ended, without a model call')]
        : []),
      fr('Version', r.version, r.trigger === 'test' ? 'Test run' : `Started by ${app || r.trigger}`),
      ...(app && r.meta?.session_id
        ? [fr(`${app} conversation`, String(r.meta.session_id), r.meta.message_id ? `Message ${r.meta.message_id}` : '')]
        : []),
      fr('Started', relTime(r.started_at ?? r.created_at, c.now), r.created_by ? `by ${r.created_by}` : ''),
      fr('Duration', r.finished_at ? fmtDur(ms(r.started_at ?? r.created_at, r.finished_at)) : active ? 'Running' : '—', `${r.agent_jobs} agent ${r.agent_jobs === 1 ? 'job' : 'jobs'} in KAP`),
    ],
  });
  const ended = r.status === 'failed' || r.status === 'cancelled';
  /** a step the stopped run never finished is "Not reached" / "Stopped", not "Skipped" */
  const pill = (s: WfRunStep): ReturnType<typeof stP> =>
    ended && (s.status === 'pending' || s.status === 'running') ? (s.seq == null ? ['draft', 'Not reached'] : ['rejected', 'Stopped']) : s.status === 'skipped' ? ['draft', 'Not on this path'] : STEP_P[s.status];
  const row = (s: WfRunStep, i: number | null): Row => ({
    key: 'st:' + s.node_id,
    cells: [
      cell(i == null ? '—' : String(i + 1)),
      cell(s.label, { sub: KL[s.kind] ?? s.kind }),
      cell('', { p: pill(s) }),
      cell(trunc(s.note || (s.output ?? '') || '—', 110)),
      cell(fmtDur(ms(s.started_at, s.finished_at))),
    ],
    kv: [
      { k: 'Status', v: stepSt(s) + (s.attempts > 1 ? ` (attempt ${s.attempts})` : '') },
      ...(s.note ? [{ k: 'Detail', v: s.note }] : []),
      ...(s.input && s.kind !== 'entry' ? [{ k: s.kind === 'agent' || s.kind === 'aggregate' ? 'Prompt sent to the agent' : 'Input', v: s.input }] : []),
      ...(s.output ? [{ k: 'Output', v: s.output }] : []),
      ...(s.chosen?.length ? [{ k: 'Paths taken', v: s.chosen.join(', '), mono: true }] : []),
      ...(s.job_id ? [{ k: 'KAP job', v: s.job_id, mono: true }] : []),
    ],
    keepKv: true,
    acts: [
      ...(s.job_id ? [act('Open trace', () => c.go.trace(s.job_id!))] : []),
      ...(s.status === 'waiting' && c.canExec ? [act('Approve', () => c.a.approve(s), 'primary'), act('Reject', () => c.a.reject(s))] : []),
    ],
  });
  sections.push({
    title: 'Steps',
    badge: String(ran.length),
    note: 'In the order they ran. Click a step for its prompt, output and trace.',
    mode: 'panel',
    cols: ['#', 'Step', 'Status', 'Detail', 'Time'],
    rows: ran.map((s, i) => row(s, i)),
    empty: active ? 'Starting…' : 'No step ran.',
  });
  // ratings the application's users gave this answer (Ask AI: "Was this answer useful?"), newest first
  if (r.feedback && r.feedback.length)
    sections.push({
      title: 'User feedback',
      badge: String(r.feedback.length),
      note: 'Ratings from 1 to 5 the users of the application gave this answer, newest first.',
      cols: ['Rating', 'Comment', 'From', 'When'],
      rows: r.feedback.map((f) => ({
        key: 'fb:' + f.id,
        cells: [
          cell(`${f.rating} / 5`, { sub: f.rating >= 4 ? 'Useful' : f.rating <= 2 ? 'Not useful' : 'Mixed' }),
          cell(f.comment || '—'),
          cell(f.source || '—'),
          cell(relTime(f.created_at, c.now)),
        ],
      })),
    });
  if (notRun.length)
    sections.push({
      title: 'Not run',
      note: ended ? 'Steps the run did not reach before it stopped, and steps on paths this request did not take.' : 'Steps on paths this request did not take.',
      mode: 'panel',
      cols: ['#', 'Step', 'Status', 'Detail', 'Time'],
      rows: notRun.map((s) => row(s, null)),
    });
  return {
    head: {
      title,
      status: stP(runSt(r)),
      sub: `${r.workflow_name ?? r.workflow_id} · ${r.version}`,
      acts: [
        act('Show in run history', c.go.replay),
        ...(!active && c.a.addCase ? [act('Add to test set', c.a.addCase)] : []),
        ...(active && c.canExec ? [act('Cancel run', c.a.cancel)] : []),
      ],
    },
    sections,
    wide: true,
  };
}
