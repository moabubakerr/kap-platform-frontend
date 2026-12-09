/**
 * Workflows through the platform API (our layer on top of KAP; KAP has no
 * workflow orchestration): `/api/platform/t/{tenantId}/workflows|workflow-runs`.
 *
 * The platform stores each workflow as the console's document (name, purpose,
 * versions with their graph) and runs a version step by step: agent steps are
 * ordinary KAP jobs (traced in Monitoring); routers, validators, human review,
 * fallbacks and the output run in the platform.
 */
import { pgCall, type PgPage } from './platformPg';

export const WF_FEATURE_MISSING = 'Workflows are not available on this environment yet. Ask the platform team to enable them.';

export interface WfDocRecord {
  id: string;
  /** the console's Workflow without `id` and the session metrics */
  doc: Record<string, unknown>;
  last_run: { id: string; status: WfRunStatus; version: string; created_at: string; finished_at: string | null } | null;
  created_at: string;
  updated_at: string;
}

export type WfRunStatus = 'queued' | 'running' | 'waiting' | 'succeeded' | 'failed' | 'cancelled';
export type WfStepStatus = 'pending' | 'running' | 'waiting' | 'done' | 'failed' | 'skipped';

export interface WfRunStep {
  node_id: string;
  kind: string;
  label: string;
  status: WfStepStatus;
  /** order in which the step started (null: never started) */
  seq: number | null;
  input: string | null;
  output: string | null;
  note: string | null;
  /** router: the node ids of the paths taken */
  chosen: string[] | null;
  job_id: string | null;
  attempts: number;
  started_at: string | null;
  finished_at: string | null;
}

/** How a finished run answered (platform `graph.outcome`). */
export interface WfOutcome {
  parts: { step: string; label: string; kind: string; by: string[]; text: string }[];
  /** labels of the agent / fallback steps the answer comes from */
  by: string[];
  route: { step: string; label: string; to: string[] }[];
  checks: { step: string; label: string; passed: boolean; note: string | null }[];
  verified: boolean | null;
  fallback: boolean;
}

export interface WfRunRec {
  id: string;
  workflow_id: string;
  workflow_name: string | null;
  version: string;
  /** app: started by an application for one of its users (e.g. Ask AI) */
  trigger: 'test' | 'api' | 'eval' | 'schedule' | 'app';
  input: string;
  /** the question as rewritten for a follow-up (the Question rewrite step), else null */
  question?: string | null;
  /** the caller's references, e.g. {source: 'askai', session_id, message_id} */
  meta?: Record<string, string | number | boolean | null>;
  /** single run: the conversation so far the caller sent with the request */
  context?: string | null;
  /** single run: what produced the answer */
  outcome?: WfOutcome;
  status: WfRunStatus;
  answer: string | null;
  error: string | null;
  fallback_used: boolean;
  agent_jobs: number;
  created_by: string | null;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
  /** list: [node id, status, seq] per step in run order */
  path?: [string, WfStepStatus, number | null][];
  /** single run: the graph as run and every step */
  cfg?: Record<string, unknown>;
  steps?: WfRunStep[];
  /** single run: ratings the application's users gave the answer (e.g. Ask AI), newest first */
  feedback?: WfFeedback[];
  /** list: the latest rating, or null */
  rating?: number | null;
  /** how well the answer is grounded in what the steps found, measured in code when the run succeeded (platform grounding.py); null otherwise */
  grounding?: WfGrounding | null;
}

export interface WfGrounding {
  /** distinct figures the answer states, and how many are in the question or the steps' results */
  figures: number;
  found: number;
  unsupported: string[];
  /** the facts' indicators the answer uses, and how many carry a source */
  indicators: number;
  sourced: number;
  unsourced: string[];
  /** found / figures; null when the answer states no figures */
  score: number | null;
  /** sourced / indicators; null when the answer uses no indicator */
  coverage: number | null;
  problems: string[];
  /** none: a greeting or a refusal, no evidence needed */
  assessment: 'supported' | 'partly' | 'flagged' | 'none';
}

export interface WfFeedback {
  id: string;
  rating: number;
  comment: string | null;
  source: string;
  message_id: string | null;
  created_at: string;
}

/** A rating with the run it rates: the Feedback page's list (newest first). */
export interface WfFeedbackRec extends WfFeedback {
  run_id: string;
  workflow_id: string;
  workflow_name: string | null;
  version: string;
  input: string;
  question: string | null;
  answer: string | null;
  run_status: WfRunStatus;
  meta: Record<string, string | number | boolean | null> | null;
}
export const listWfFeedback = (tid: string, q: { limit?: number; offset?: number } = {}) => pgCall<PgPage<WfFeedbackRec>>(tid, 'GET', 'workflow-runs/feedback', undefined, { limit: 200, ...q });

export interface WfRunStart {
  workflow_id: string;
  input: string;
  version?: string;
  /** a test of the designer's unsaved changes */
  cfg?: unknown;
  trigger?: 'test' | 'api' | 'eval' | 'schedule';
  created_by?: string;
}

export const listWorkflows = (tid: string) => pgCall<PgPage<WfDocRecord>>(tid, 'GET', 'workflows');

/** A step the platform runs itself (a designer tool step): what it does, its settings, where it is used. */
export interface PlatformTool {
  id: string;
  label: string;
  /** 'rule': deterministic code; 'AI': one model call */
  kind: 'rule' | 'AI';
  module: string;
  what: string;
  how: string;
  reads: string[];
  produces: string[];
  settings: { k: string; label: string; hint: string; default: string }[];
  used_by: { workflow: string; name: string; version: string; step: string; label: string }[];
}
export const listPlatformTools = (tid: string) => pgCall<PgPage<PlatformTool>>(tid, 'GET', 'platform-tools');
export const putWorkflow = (tid: string, id: string, doc: unknown) => pgCall<WfDocRecord>(tid, 'PUT', `workflows/${encodeURIComponent(id)}`, { doc });
export const deleteWorkflow = (tid: string, id: string) => pgCall<void>(tid, 'DELETE', `workflows/${encodeURIComponent(id)}`);
/** job_id: the run one of whose steps is that KAP job */
export const listWfRuns = (tid: string, q: { workflow_id?: string; job_id?: string; trigger?: string; limit?: number; offset?: number } = {}) => pgCall<PgPage<WfRunRec>>(tid, 'GET', 'workflow-runs', undefined, { limit: 200, ...q });
export const getWfRun = (tid: string, id: string) => pgCall<WfRunRec>(tid, 'GET', `workflow-runs/${id}`);
/** 422 `workflow_invalid` (data.problems) when the graph cannot run; 409 when the workflow is disabled. */
export const startWfRun = (tid: string, body: WfRunStart) => pgCall<WfRunRec>(tid, 'POST', 'workflow-runs', body);
export const cancelWfRun = (tid: string, id: string) => pgCall<WfRunRec>(tid, 'POST', `workflow-runs/${id}/cancel`);
export const reviewWfStep = (tid: string, runId: string, nodeId: string, body: { approve: boolean; answer?: string; comment?: string }) =>
  pgCall<WfRunRec>(tid, 'POST', `workflow-runs/${runId}/steps/${encodeURIComponent(nodeId)}/review`, body);
