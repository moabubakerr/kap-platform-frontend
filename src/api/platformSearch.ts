/**
 * Search indexes through the platform API: a copy of a source table indexed by the platform
 * (keywords + meaning) and searched by KAP agents through the platform's MCP tools
 * `list_search_indexes` and `search_index`. `/api/platform/t/{tid}/search-indexes|search-runs|search-mcp`.
 */
import { pgCall, type PgPage } from './platformPg';

export const SEARCH_FEATURE_MISSING = 'The platform API on the test stand does not have search indexes yet — update platform-api (migration 0009).';

export type FieldKind = 'text' | 'number' | 'date' | 'bool' | 'other';
export interface IndexField {
  name: string;
  label: string;
  kind?: FieldKind;
  searchable: boolean;
  filterable: boolean;
  retrievable: boolean;
}
export interface RowFilter {
  column: string;
  op: '=' | '!=' | 'is_true' | 'is_false' | 'is_not_null';
  value?: string;
}
export type IndexStatus = 'new' | 'building' | 'ready' | 'failed';

export interface SearchRun {
  id: string;
  index_id: string;
  index_name: string | null;
  trigger: 'manual' | 'schedule';
  status: 'queued' | 'running' | 'succeeded' | 'failed';
  counts: { read: number; new: number; changed: number; removed: number; unchanged: number; embedded: number } | null;
  error: string | null;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
}

export interface SearchIndex {
  id: string;
  name: string;
  description: string;
  source_id: string;
  source_name: string | null;
  table: string;
  key: string;
  fields: IndexField[];
  filters: RowFilter[];
  schedule_minutes: number | null;
  next_run_at: string | null;
  status: IndexStatus;
  /** 0 = never built */
  version: number;
  doc_count: number;
  embedded_count: number;
  last_error: string | null;
  last_run: Pick<SearchRun, 'id' | 'status' | 'counts' | 'error' | 'created_at' | 'finished_at'> | null;
  created_at: string;
  updated_at: string;
}

export interface IndexIn {
  name: string;
  description?: string;
  source_id: string;
  table: string;
  key: string;
  fields: IndexField[];
  filters?: RowFilter[];
  schedule_minutes?: number | null;
}

export interface SearchFilter {
  field: string;
  op: string;
  value: unknown;
}
export interface SearchHit {
  key: string;
  score: number;
  matched: ('keywords' | 'meaning' | 'filter')[];
  fields: Record<string, unknown>;
}
export interface SearchResult {
  index: string;
  matches: number;
  results: SearchHit[];
  meaning_search: boolean;
}

export interface McpInfo {
  server_name: string;
  /** what KAP calls */
  url: string;
  header: string;
  token_set: boolean;
  tools: string[];
}
export interface McpRegistered {
  server: { id: string; name: string; type: string; base_url: string; is_active: boolean };
  check: { status: 'ok' | 'unavailable'; checked_at: string; reason_code: string | null; missing_tools: string[] | null };
  tools: string[];
}

export const listSearchIndexes = (tid: string) => pgCall<PgPage<SearchIndex>>(tid, 'GET', 'search-indexes');
export const getSearchIndex = (tid: string, id: string) => pgCall<SearchIndex>(tid, 'GET', `search-indexes/${id}`);
/** Creates the index and starts its first build. 422 with data.problems for a bad definition. */
export const createSearchIndex = (tid: string, body: IndexIn) => pgCall<SearchIndex>(tid, 'POST', 'search-indexes', body);
export const patchSearchIndex = (tid: string, id: string, body: Partial<Omit<IndexIn, 'name' | 'source_id'>>) => pgCall<SearchIndex>(tid, 'PATCH', `search-indexes/${id}`, body);
export const deleteSearchIndex = (tid: string, id: string) => pgCall<void>(tid, 'DELETE', `search-indexes/${id}`);
export const buildSearchIndex = (tid: string, id: string) => pgCall<SearchRun>(tid, 'POST', `search-indexes/${id}/build`);
export const trySearch = (tid: string, id: string, body: { query?: string; filters?: SearchFilter[]; top?: number }) => pgCall<SearchResult>(tid, 'POST', `search-indexes/${id}/search`, body);
export const listSearchRuns = (tid: string, indexId?: string) => pgCall<PgPage<SearchRun>>(tid, 'GET', 'search-runs', undefined, { index_id: indexId, limit: 50 });
export const getMcpInfo = (tid: string) => pgCall<McpInfo>(tid, 'GET', 'search-mcp');
/** Registers (or updates) the platform's MCP server in KAP and runs KAP's check. */
export const registerMcp = (tid: string) => pgCall<McpRegistered>(tid, 'POST', 'search-mcp/register');
