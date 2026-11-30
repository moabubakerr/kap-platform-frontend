import { describe, expect, it, vi } from 'vitest';
import type { SearchIndex } from '@/api/platformSearch';
import { fieldsOf, indexAgentPrompt, indexesScreen, indexScreen, kindOf, meaningText, parseRowFilters, parseSearchFilters, rowFiltersText, suggest, type SearchCtx, type SearchState } from './searchView';

const NOW = Date.parse('2026-11-29T12:00:00Z');
const COLS = [
  { name: 'facility_id', type: 'text' }, { name: 'name_en', type: 'text' }, { name: 'governorate', type: 'text' }, { name: 'beds', type: 'integer' },
  { name: 'highlights', type: 'text' }, { name: 'opened_on', type: 'date' }, { name: 'is_operational', type: 'boolean' }, { name: 'photo', type: 'bytea' },
];

const IX: SearchIndex = {
  id: 'i1', name: 'rimal_facilities', description: 'Hospitals and clinics.', source_id: 's1', source_name: 'rimal_health_pg', table: 'public.facilities', key: 'facility_id',
  fields: [
    { name: 'name_en', label: 'Name en', kind: 'text', searchable: true, filterable: false, retrievable: true },
    { name: 'governorate', label: 'Governorate', kind: 'text', searchable: false, filterable: true, retrievable: true },
    { name: 'beds', label: 'Beds', kind: 'number', searchable: false, filterable: true, retrievable: true },
  ],
  filters: [{ column: 'is_operational', op: 'is_true' }], schedule_minutes: 60, next_run_at: '2026-11-29T13:00:00Z', status: 'ready', version: 2, doc_count: 6, embedded_count: 6,
  last_error: null, last_run: { id: 'r1', status: 'succeeded', counts: { read: 6, new: 0, changed: 1, removed: 0, unchanged: 5, embedded: 1 }, error: null, created_at: '2026-11-29T11:00:00Z', finished_at: '2026-11-29T11:00:10Z' },
  created_at: '', updated_at: '',
};

describe('helpers', () => {
  it('reads column types and suggests attributes', () => {
    expect([kindOf('integer'), kindOf('character varying'), kindOf('timestamp with time zone'), kindOf('boolean'), kindOf('bytea')]).toEqual(['number', 'text', 'date', 'bool', 'other']);
    const s = suggest(COLS, 'facility_id');
    expect(s.searchable).toEqual(['name_en', 'highlights']);
    expect(s.filterable).toEqual(['name_en', 'governorate', 'beds', 'opened_on', 'is_operational']);
    expect(s.returned).not.toContain('photo');
    const f = fieldsOf(COLS, ['name_en'], ['beds'], ['name_en', 'beds', 'photo']);
    expect(f).toEqual([
      { name: 'name_en', label: 'Name en', kind: 'text', searchable: true, filterable: false, retrievable: true },
      { name: 'beds', label: 'Beds', kind: 'number', searchable: false, filterable: true, retrievable: true },
    ]);
  });

  it('parses row filters and search filters', () => {
    const r = parseRowFilters("is_operational is true\nstatus = 'published'\nclosed_on is not null\nkind != draft");
    expect(r.filters).toEqual([
      { column: 'is_operational', op: 'is_true' }, { column: 'status', op: '=', value: 'published' }, { column: 'closed_on', op: 'is_not_null' }, { column: 'kind', op: '!=', value: 'draft' },
    ]);
    expect(rowFiltersText(r.filters)).toBe('is_operational is true\nstatus = published\nclosed_on is not null\nkind != draft');
    expect(parseRowFilters('status like x').error).toMatch(/Row filter "status like x"/);
    const s = parseSearchFilters('governorate = Southern Governorate\nbeds >= 100\ngovernorate in Capital Governorate, Coastal Governorate\nname contains clinic');
    expect(s.filters).toEqual([
      { field: 'governorate', op: '=', value: 'Southern Governorate' }, { field: 'beds', op: '>=', value: 100 },
      { field: 'governorate', op: 'in', value: ['Capital Governorate', 'Coastal Governorate'] }, { field: 'name', op: 'contains', value: 'clinic' },
    ]);
    expect(parseSearchFilters('just words').error).toMatch(/field operator value/);
  });

  it('writes the agent prompt and the meaning-search status', () => {
    const p = indexAgentPrompt('rimal_facilities', 'Hospitals and clinics.');
    expect(p).toContain('search index "rimal_facilities" (Hospitals and clinics)');
    expect(p).toContain('call search_index with index "rimal_facilities"');
    expect([meaningText({ doc_count: 6, embedded_count: 6 }), meaningText({ doc_count: 6, embedded_count: 0 }), meaningText({ doc_count: 6, embedded_count: 2 })]).toEqual(['On', 'Off (keywords only)', 'Partly (2 of 6 rows)']);
  });
});

describe('screens', () => {
  const st: SearchState = {
    missing: false, indexes: [IX], runs: { i1: [{ id: 'r1', index_id: 'i1', index_name: 'rimal_facilities', trigger: 'schedule', status: 'succeeded', counts: IX.last_run!.counts, error: null, created_at: '2026-11-29T11:00:00Z', started_at: null, finished_at: null }] },
    tries: { i1: { query: 'remote care', filters: 'beds > 100', result: { index: 'rimal_facilities', matches: 2, meaning_search: true, results: [{ key: 'RH-04', score: 0.03, matched: ['keywords', 'meaning'], fields: { name_en: 'Southern District Hospital', governorate: 'Southern Governorate', beds: 110 } }] } } },
    mcp: { server_name: 'platform_search', url: 'http://platform-api:8080/mcp/t/x', header: 'Authorization', token_set: true, tools: ['list_search_indexes', 'search_index'] },
    registered: null,
  };
  const ctx = (over: Partial<SearchCtx> = {}): SearchCtx => ({
    st, loading: false, error: null, now: NOW, canEdit: true,
    a: Object.fromEntries(['create', 'edit', 'build', 'remove', 'tryIt', 'register', 'createAgent'].map((k) => [k, vi.fn()])) as unknown as SearchCtx['a'],
    go: { index: vi.fn(), list: vi.fn(), source: vi.fn() },
    ...over,
  });

  it('lists indexes and the KAP setup', () => {
    const m = indexesScreen(ctx());
    expect(m.head.add?.l).toBe('New search index');
    const row = m.sections[0].rows![0];
    expect(row.cells.map((c) => c.v)).toEqual(['rimal_facilities', 'public.facilities', '6', 'On', '', '']);
    expect(row.cells[5].sub).toBe('6 read · 1 changed · 1 embedded · 1 h ago');
    expect(m.sections[1].title).toBe('Use in KAP agents');
    expect(m.sections[1].sacts!.map((a) => a.l)).toEqual(['Register in KAP']);
    expect(indexesScreen(ctx({ st: { ...st, missing: true } })).sections[0].callout).toMatch(/Search indexes are not available on this environment yet/);
  });

  it('shows one index with its fields, the search tried and its builds', () => {
    const c = ctx();
    const m = indexScreen(c, 'i1');
    expect(m.head.status).toEqual(['approved', 'Ready']);
    expect(m.head.add?.l).toBe('Create an agent that uses it');
    expect(m.head.acts!.map((a) => a.l)).toEqual(['Try a search', 'Build now', 'Edit', 'Delete', 'Back to indexes']);
    expect(m.sections.map((s) => s.title)).toEqual(['Index', 'Fields', 'Try a search', 'Builds', 'Use in KAP agents']);
    expect(m.sections[0].rows!.find((r) => r.cells[0].v === 'Rows included')!.cells[1].v).toBe('is_operational is true');
    const hit = m.sections[2].rows![0];
    expect(hit.cells.map((x) => x.v)).toEqual(['1', 'RH-04', 'Southern District Hospital', 'keywords, meaning', '0.030']);
    expect(hit.kv!.find((k) => k.k === 'Beds')!.v).toBe('110');
    expect(m.sections[2].note).toBe('“remote care” with beds > 100 · 2 matching · words and meaning');
    m.head.add!.f();
    expect(c.a.createAgent).toHaveBeenCalledWith(IX);
  });

  it('waits for the first build', () => {
    const m = indexScreen(ctx({ st: { ...st, indexes: [{ ...IX, status: 'new', version: 0, doc_count: 0, embedded_count: 0, last_run: null }], runs: {}, tries: {} } }), 'i1');
    expect(m.head.add).toBeUndefined();
    expect(m.sections[0].callout).toMatch(/^Building/);
  });
});
