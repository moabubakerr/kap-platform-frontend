/**
 * Agent prompt versions through the platform API: `/api/platform/t/{tenantId}/prompt-versions/{agent}`.
 * KAP keeps an agent's system prompt but never returns it, so the platform keeps every saved
 * version; every browser and every user sees the same history.
 */
import { pgCall } from './platformPg';

export interface PromptVersionRec {
  n: number;
  /** ISO 8601 */
  at: string;
  by: string;
  note: string;
  blocks: { id: string; kind: string; text: string; policy?: string }[];
  text: string;
}

const path = (agent: string) => `prompt-versions/${encodeURIComponent(agent)}`;

export const listPromptVersions = (tid: string, agent: string) => pgCall<{ items: PromptVersionRec[] }>(tid, 'GET', path(agent));
/** a new version, or the latest one when the text is unchanged */
export const addPromptVersion = (tid: string, agent: string, body: { text: string; blocks: unknown[]; by: string; note: string }) =>
  pgCall<PromptVersionRec>(tid, 'POST', path(agent), body);
export const renamePromptHistory = (tid: string, from: string, to: string) => pgCall<void>(tid, 'POST', `${path(from)}/rename`, { to });
