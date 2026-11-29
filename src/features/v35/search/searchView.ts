/**
 * Search indexes (live tenant, platform API) as ScreenModels, plus the pure helpers of their dialogs:
 * default field attributes, row-filter and search-filter text, and the agent prompt. No React, no fetches.
 */
import { act, cell, fr } from '@/engine/build';
import type { Row, ScreenModel, Section } from '@/engine/types';
import type { FieldKind, IndexField, McpInfo, McpRegistered, RowFilter, SearchFilter, SearchIndex, SearchResult, SearchRun } from '@/api/platformSearch';
import { SEARCH_FEATURE_MISSING } from '@/api/platformSearch';
import { relTime } from '@/features/v35/agents/fromKap';

export const SEARCH_INDEX_TOOLS = ['list_search_indexes', 'search_index'] as const;

// ------------------------------------------------------------------ helpers
const TEXT = ['text', 'character varying', 'character', 'citext', 'name'];
const NUM = ['smallint', 'integer', 'bigint', 'numeric', 'real', 'double precision'];
const DATE = ['date', 'timestamp without time zone', 'timestamp with time zone'];

export function kindOf(pgType: string): FieldKind {
  const t = pgType.toLowerCase();
  return TEXT.includes(t) ? 'text' : NUM.includes(t) ? 'number' : DATE.includes(t) ? 'date' : t === 'boolean' ? 'bool' : 'other';
}

export const labelOf = (name: string) => {
  const s = name.replace(/_/g, ' ').trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
};

/** Fields from the chosen columns: searchable text, filterable fields, fields returned to the agent. */
export function fieldsOf(columns: { name: string; type: string }[], searchable: string[], filterable: string[], returned: string[]): IndexField[] {
  const used = new Set([...searchable, ...filterable, ...returned]);
  return columns
    .filter((c) => used.has(c.name) && kindOf(c.type) !== 'other')
    .map((c) => ({ name: c.name, label: labelOf(c.name), kind: kindOf(c.type), searchable: searchable.includes(c.name), filterable: filterable.includes(c.name), retrievable: returned.includes(c.name) }));
}

/** Suggested choices from the column types: long text searchable, short text and other types filterable, everything returned. */
export function suggest(columns: { name: string; type: string }[], key: string) {
  const usable = columns.filter((c) => kindOf(c.type) !== 'other');
  const longText = /(description|summary|details?|notes?|text|overview|challenges?|highlights?|services|changes|resolution|cause|body|content|comment)/i;
  return {
    searchable: usable.filter((c) => kindOf(c.type) === 'text' && (longText.test(c.name) || /name|title/i.test(c.name))).map((c) => c.name),
    filterable: usable.filter((c) => c.name !== key && (kindOf(c.type) !== 'text' || !longText.test(c.name))).map((c) => c.name),
    returned: usable.map((c) => c.name),
  };
}

const ROW_RE = /^\s*([A-Za-z_][\w]*)\s*(?:(=|!=)\s*(.+?)|is\s+(true|false|not null))\s*$/i;

/** Row filters typed one per line: `status = published`, `is_operational is true`, `closed_on is not null`. */
export function parseRowFilters(text: string): { filters: RowFilter[]; error: string } {
  const filters: RowFilter[] = [];
  for (const line of text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
    const m = ROW_RE.exec(line);
    if (!m) return { filters: [], error: `Row filter "${line}": write "column = value", "column != value", "column is true", "column is false" or "column is not null".` };
    if (m[2]) filters.push({ column: m[1], op: m[2] as '=' | '!=', value: m[3].replace(/^['"]|['"]$/g, '') });
    else filters.push({ column: m[1], op: m[4].toLowerCase() === 'true' ? 'is_true' : m[4].toLowerCase() === 'false' ? 'is_false' : 'is_not_null' });
  }
  return { filters, error: '' };
}

export function rowFiltersText(fs: RowFilter[] | null | undefined): string {
  return (fs ?? []).map((f) => (f.op === 'is_true' ? `${f.column} is true` : f.op === 'is_false' ? `${f.column} is false` : f.op === 'is_not_null' ? `${f.column} is not null` : `${f.column} ${f.op} ${f.value ?? ''}`)).join('\n');
}

const SEARCH_RE = /^\s*([A-Za-z_][\w]*)\s*(>=|<=|!=|=|>|<|\bin\b|\bcontains\b)\s*(.+?)\s*$/i;

/** Search filters typed one per line: `governorate = Southern Governorate`, `beds > 100`, `governorate in Capital Governorate, Coastal Governorate`. */
export function parseSearchFilters(text: string): { filters: SearchFilter[]; error: string } {
  const filters: SearchFilter[] = [];
  for (const line of text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
    const m = SEARCH_RE.exec(line);
    if (!m) return { filters: [], error: `Filter "${line}": write "field operator value", e.g. "beds > 100".` };
    const op = m[2].toLowerCase();
    const raw = m[3].replace(/^['"]|['"]$/g, '');
    const num = Number(raw);
    const value = op === 'in' ? raw.split(',').map((x) => x.trim()).filter(Boolean) : raw !== '' && !Number.isNaN(num) && /^-?[\d.]+$/.test(raw) ? num : raw;
    filters.push({ field: m[1], op, value });
  }
  return { filters, error: '' };
}

/** The system prompt an agent on this index starts with. */
export function indexAgentPrompt(index: string, about: string): string {
  return [
    `You answer questions using the search index "${index}"${about ? ` (${about.replace(/\.$/, '')})` : ''}.`,
    `Always call search_index with index "${index}". Put the words of the question in "query", and use "filters" for exact conditions on filterable fields (call list_search_indexes to see the fields and their allowed values).`,
    'Answer only from the rows the tool returns: quote numbers, names and dates exactly. If no row matches, say that there is no record of it. Answer in the language of the question.',
  ].join('\n');
}

export const STATUS_P: Record<SearchIndex['status'], ['approved' | 'submitted' | 'rejected' | 'draft', string]> = {
  ready: ['approved', 'Ready'],
  building: ['submitted', 'Building'],
  new: ['submitted', 'Waiting for first build'],
  failed: ['rejected', 'Build failed'],
};
const RUN_P: Record<SearchRun['status'], ['approved' | 'submitted' | 'rejected', string]> = {
  queued: ['submitted', 'Queued'],
  running: ['submitted', 'Building'],
  succeeded: ['approved', 'Succeeded'],
  failed: ['rejected', 'Failed'],
};

export function countsText(c: SearchRun['counts']): string {
  if (!c) return '—';
  const parts = [`${c.read} read`];
  for (const [k, l] of [['new', 'new'], ['changed', 'changed'], ['removed', 'removed']] as const) if (c[k]) parts.push(`${c[k]} ${l}`);
  if (!c.new && !c.changed && !c.removed) parts.push('no change');
  if (c.embedded) parts.push(`${c.embedded} embedded`);
  return parts.join(' · ');
}

export const meaningText = (i: Pick<SearchIndex, 'doc_count' | 'embedded_count'>) =>
  !i.doc_count ? '—' : i.embedded_count === i.doc_count ? 'On' : i.embedded_count === 0 ? 'Off (keywords only)' : `Partly (${i.embedded_count} of ${i.doc_count} rows)`;

// ------------------------------------------------------------------ screens
export interface SearchState {
  missing: boolean;
  indexes: SearchIndex[];
  runs: Record<string, SearchRun[]>;
  tries: Record<string, { query: string; filters: string; result?: SearchResult; error?: string }>;
  mcp: McpInfo | null;
  registered: McpRegistered | null;
}

export interface SearchCtx {
  st: SearchState | undefined;
  loading: boolean;
  error: string | null;
  now: number;
  canEdit: boolean;
  a: {
    create: () => void;
    edit: (i: SearchIndex) => void;
    build: (i: SearchIndex) => void;
    remove: (i: SearchIndex) => void;
    tryIt: (i: SearchIndex) => void;
    register: () => void;
    createAgent: (i: SearchIndex) => void;
  };
  go: { index: (id: string) => void; list: () => void; source: (name: string) => void };
}

export const INTRO =
  'A search index is a copy of one table that the platform indexes by words and by meaning. KAP agents search it through two platform tools, list_search_indexes and search_index, and get the exact rows back: every field as it is in the table, with exact filters (e.g. governorate = Southern Governorate, beds > 100). Use it for any table; keep KAP document collections for real documents (PDF, Word).';

function blocked(c: SearchCtx): Section[] | null {
  if (c.st?.missing) return [{ callout: SEARCH_FEATURE_MISSING }];
  if (c.error && !c.st) return [{ callout: `Could not load search indexes from the platform API: ${c.error}` }];
  return null;
}

export function mcpSection(c: SearchCtx): Section {
  const m = c.st?.mcp;
  const r = c.st?.registered;
  const rows: Row[] = [
    fr('Tools for agents', SEARCH_INDEX_TOOLS.join(', '), 'Add these two names to an agent’s allowed tools. They serve every index of this tenant.'),
    fr('MCP endpoint', m?.url ?? '—', m ? `KAP sends the header ${m.header}; the token is set on the platform (PLATFORM_MCP_TOKEN)${m.token_set ? '' : ' — NOT SET: KAP cannot call the tools'}` : ''),
  ];
  if (r)
    rows.push(
      r.check.status === 'ok'
        ? fr('Registered in KAP', `OK · ${r.server.name}`, r.check.missing_tools?.length ? `KAP’s configuration lists tools the server does not offer: ${r.check.missing_tools.join(', ')}` : 'KAP reached the endpoint and completed the MCP handshake.')
        : fr('Registered in KAP', 'KAP could not reach it', `Check failed (${r.check.reason_code ?? 'no reason'}): platform-api must be on KAP’s OUTBOUND_PRIVATE_ALLOWLIST and on KAP’s network.`),
    );
  return {
    form: true,
    title: 'Use in KAP agents',
    note: 'One-time setup: register the platform’s MCP server in KAP, then make sure the two tools are in the tenant configuration (KAP does not let tenants add tool names over its API: ask the KAP team once to add list_search_indexes and search_index for the platform_search server).',
    sacts: c.canEdit ? [act(r ? 'Register again' : 'Register in KAP', c.a.register, r ? 'outline' : 'primary')] : [],
    rows,
  };
}

export function indexesScreen(c: SearchCtx): ScreenModel {
  const head = { title: 'Search Indexes', add: c.canEdit ? act('New search index', c.a.create, 'primary') : undefined };
  const b = blocked(c);
  if (b) return { head, sections: b };
  const list = c.st?.indexes ?? [];
  return {
    head,
    sections: [
      { callout: INTRO },
      {
        title: 'Indexes',
        badge: String(list.length),
        mode: 'inline',
        empty: c.loading ? 'Loading…' : 'No search indexes yet. Create one from a table of a PostgreSQL data source.',
        cols: ['Index', 'Source table', 'Rows', 'Meaning search', 'Status', 'Last build'],
        rows: list.map((i) => ({
          key: 'si:' + i.id,
          cells: [
            cell(i.name, { m: true, sub: i.description || undefined }),
            cell(i.table, { sub: i.source_name ?? undefined }),
            cell(i.doc_count.toLocaleString('en-US')),
            cell(meaningText(i)),
            cell('', { p: STATUS_P[i.status] }),
            i.last_run ? cell('', { p: RUN_P[i.last_run.status], sub: `${countsText(i.last_run.counts)} · ${relTime(i.last_run.created_at, c.now)}` }) : cell('Never'),
          ],
          acts: [act('Open', () => c.go.index(i.id)), ...(c.canEdit ? [act('Build now', () => c.a.build(i))] : [])],
          onClick: () => c.go.index(i.id),
        })),
      },
      mcpSection(c),
    ],
  };
}

const fmtVal = (v: unknown) => (v == null || v === '' ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v));

export function indexScreen(c: SearchCtx, id: string): ScreenModel {
  const b = blocked(c);
  if (b) return { head: { title: 'Search index' }, sections: b };
  const i = c.st?.indexes.find((x) => x.id === id);
  if (!i) return { head: { title: 'Search index' }, sections: [{ callout: c.loading || !c.st ? 'Loading…' : 'No such index. It may have been deleted.' }] };
  const runs = c.st?.runs[id] ?? [];
  const t = c.st?.tries[id];
  const busy = i.status === 'building' || i.status === 'new' || runs.some((r) => r.status === 'queued' || r.status === 'running');
  const sections: Section[] = [];
  if (i.last_error) sections.push({ callout: `Last build: ${i.last_error}` });
  if (busy) sections.push({ callout: 'Building: the platform reads the table, compares every row with the index and embeds what is new or changed. This page updates by itself.' });
  sections.push({
    form: true,
    title: 'Index',
    rows: [
      fr('Name used by agents', i.name, 'Agents pass it as "index" to search_index'),
      fr('What it holds', i.description || '—', 'Told to agents by list_search_indexes'),
      fr('Source', `${i.source_name ?? '—'} · ${i.table}`, `Key column ${i.key}`, i.source_name ? [act('Open source', () => c.go.source(i.source_name!))] : []),
      fr('Rows indexed', i.doc_count.toLocaleString('en-US'), i.version ? `Version ${i.version}` : 'Not built yet'),
      fr('Meaning search', meaningText(i), 'Needs the platform’s embedding server (PLATFORM_SEARCH_EMBED_URL); keyword search works without it'),
      fr('Refresh', i.schedule_minutes ? `Every ${i.schedule_minutes >= 60 ? `${i.schedule_minutes / 60} h` : `${i.schedule_minutes} min`}` : 'Manual', i.next_run_at ? `Next ${relTime(i.next_run_at, c.now).replace(' ago', '')}` : ''),
      fr('Rows included', rowFiltersText(i.filters) || 'All rows'),
    ],
  });
  sections.push({
    title: 'Fields',
    badge: String(i.fields.length),
    note: 'Searchable: matched by words and meaning. Filterable: exact conditions. Returned: given to the agent with each row.',
    mode: 'inline',
    cols: ['Field', 'Type', 'Searchable', 'Filterable', 'Returned'],
    rows: i.fields.map((f) => ({ key: 'f:' + f.name, cells: [cell(f.label, { sub: f.name }), cell(f.kind ?? '—'), cell(f.searchable ? '✓' : ''), cell(f.filterable ? '✓' : ''), cell(f.retrievable ? '✓' : '')] })),
  });
  if (t)
    sections.push({
      title: 'Try a search',
      note: t.error ? undefined : `${[t.query && `“${t.query}”`, t.filters && t.filters.replace(/\n/g, ' · ')].filter(Boolean).join(' with ') || 'All rows'} · ${t.result ? `${t.result.matches} matching · ${t.result.meaning_search ? 'words and meaning' : 'words only'}` : 'searching…'}`,
      callout: t.error,
      sacts: [act('Search again', () => c.a.tryIt(i))],
      mode: 'panel',
      empty: t.result ? 'No row matches.' : 'Searching…',
      cols: ['#', 'Key', 'Row', 'Matched by', 'Score'],
      rows: (t.result?.results ?? []).map((h, n) => {
        const first = i.fields.find((f) => f.retrievable && f.kind === 'text');
        return {
          key: 'h:' + h.key,
          cells: [cell(String(n + 1)), cell(h.key, { m: true }), cell(first ? fmtVal(h.fields[first.name]) : '—'), cell(h.matched.join(', ') || '—'), cell(h.score.toFixed(3))],
          kv: Object.entries(h.fields).map(([k, v]) => ({ k: i.fields.find((f) => f.name === k)?.label ?? k, v: fmtVal(v) })),
          keepKv: true,
        };
      }),
    });
  sections.push({
    title: 'Builds',
    badge: String(runs.length),
    mode: 'inline',
    empty: 'No build yet.',
    cols: ['Started', 'Trigger', 'Status', 'Rows'],
    rows: runs.map((r) => ({
      key: 'r:' + r.id,
      cells: [cell(relTime(r.created_at, c.now)), cell(r.trigger === 'schedule' ? 'Schedule' : 'Manual'), cell('', { p: RUN_P[r.status], sub: r.error ?? undefined }), cell(countsText(r.counts))],
    })),
  });
  sections.push(mcpSection(c));
  return {
    head: {
      title: i.name,
      status: STATUS_P[i.status],
      sub: i.description || undefined,
      acts: [
        ...(i.version ? [act('Try a search', () => c.a.tryIt(i))] : []),
        ...(c.canEdit && i.version && !busy ? [act('Build now', () => c.a.build(i))] : []),
        ...(c.canEdit ? [act('Edit', () => c.a.edit(i)), act('Delete', () => c.a.remove(i))] : []),
        act('Back to indexes', c.go.list),
      ],
      add: i.version ? act('Create an agent that uses it', () => c.a.createAgent(i), 'primary') : c.canEdit && !busy ? act('Build now', () => c.a.build(i), 'primary') : undefined,
    },
    sections,
  };
}
