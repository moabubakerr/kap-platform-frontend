import { mock, useApi } from './client';
import { fetchJobs, runToJob, toJob } from './platformLive';
import { listWfRuns } from './platformWf';
import { LIVE_REFRESH_MS, useLiveTenant } from './live';
import { AGENTS, JOBS, TOOLS, USERS, agentById, jobById, userByName } from '@/mocks/core';

// Query hooks for shared resources. Real endpoints noted for the swap.
export const useAgents = () => useApi(['agents'], () => mock(AGENTS)); // GET /api/agents
export const useAgent = (id?: string) => useApi(['agent', id], () => mock(agentById(id) ?? null)); // GET /api/agents/{id}
/**
 * Agent jobs: real ones from the platform API for a live tenant, mocks otherwise. Live, the list also
 * holds the questions an application (Ask AI) asked that no KAP job answered: a greeting or a template
 * answer is a workflow run with platform steps only, listed as a row that opens the run.
 * The live list keeps refreshing while the console tab is in the background and refreshes again when the
 * tab is focused: the user asks in Ask AI in another tab and comes back to see the question (9 Dec 2026:
 * with the client's defaults, the interval paused in the background and nothing refetched on focus, so a
 * new question showed up only after the next one).
 */
export function useJobs() {
  const live = useLiveTenant();
  return useApi(
    ['jobs', live?.tenantId ?? 'mock'],
    async () => (live ? liveJobs(live.tenantId) : mock(JOBS)),
    live ? { refetchInterval: LIVE_REFRESH_MS, refetchIntervalInBackground: true, refetchOnWindowFocus: true, staleTime: 0 } : undefined,
  );
}

export async function liveJobs(tenantId: string) {
  const [jobs, runs] = await Promise.all([
    fetchJobs(tenantId),
    // runs without a KAP job are optional: a platform without workflows still lists the jobs
    listWfRuns(tenantId, { trigger: 'app', limit: 200 }).catch(() => ({ items: [] })),
  ]);
  const now = Date.now();
  return [...jobs.items.map((j) => toJob(j, now)), ...runs.items.filter((r) => !r.agent_jobs).map((r) => runToJob(r, now))];
}
export const useJob = (id?: string) => useApi(['job', id], () => mock(jobById(id) ?? null)); // GET /api/agents/{agent}/jobs/{job}
export const useUsers = () => useApi(['users'], () => mock(USERS)); // GET /api/users
export const useUser = (n?: string) => useApi(['user', n], () => mock(userByName(n) ?? null));
export const useTools = () => useApi(['tools'], () => mock(TOOLS)); // GET /api/tools
