/**
 * Search indexes on the live tenant: platform data, navigation and dialogs.
 * New index: pick the source → pick the table → choose the fields (wizard) → the platform builds it.
 */
import * as React from 'react';
import { useNavigate } from 'react-router-dom';
import { useBase, useScope } from '@/app/shell/AppShell';
import { createStore } from '@/engine/store';
import { useDialogs, type FormField, type FormValues } from '@/engine/dialogs';
import { useAccess } from '@/v35/access';
import { liveTenantId, useLiveLoad } from '@/v35/live';
import { PgApiError, getPgColumns, listPgSources, testPgSource, type PgColumn } from '@/api/platformPg';
import {
  buildSearchIndex, createSearchIndex, deleteSearchIndex, getMcpInfo, listSearchIndexes, listSearchRuns, patchSearchIndex, registerMcp, trySearch,
  type SearchIndex,
} from '@/api/platformSearch';
import { fieldsOf, indexAgentPrompt, labelOf, parseRowFilters, parseSearchFilters, rowFiltersText, suggest, type SearchCtx, type SearchState } from './searchView';

export const searchStore = createStore<Record<string, SearchState>>(() => ({}));
const EMPTY = (): SearchState => ({ missing: false, indexes: [], runs: {}, tries: {}, mcp: null, registered: null });

function put(tid: string, f: (s: SearchState) => void) {
  searchStore.update((all) => {
    const s = all[tid] ?? EMPTY();
    f(s);
    all[tid] = s;
  });
}

export async function loadSearch(tid: string, indexId?: string) {
  try {
    const [ix, mcp, runs] = await Promise.all([
      listSearchIndexes(tid),
      getMcpInfo(tid).catch(() => null),
      indexId ? listSearchRuns(tid, indexId).catch(() => null) : Promise.resolve(null),
    ]);
    put(tid, (s) => {
      s.missing = false;
      s.indexes = ix.items;
      s.mcp = mcp;
      if (indexId && runs) s.runs[indexId] = runs.items;
    });
  } catch (e) {
    if (e instanceof PgApiError && e.routeMissing) return put(tid, (s) => void (s.missing = true));
    throw e;
  }
}

const REFRESH: [string, number | null][] = [['Manual', null], ['Every hour', 60], ['Every 6 hours', 360], ['Every day', 1440]];
const refreshL = (m: number | null | undefined) => REFRESH.find(([, v]) => v === (m ?? null))?.[0] ?? 'Manual';
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '').replace(/^(\d)/, 'i_$1').slice(0, 41);

export function useSearch(indexId?: string): SearchCtx & { live: boolean; tid: string | null } {
  const scope = useScope();
  const key = scope.kind === 'project' ? scope.project.key : null;
  const access = useAccess(key);
  const base = useBase();
  const nav = useNavigate();
  const d = useDialogs();
  const all = searchStore.use();
  const tid0 = liveTenantId(key);
  const st = tid0 ? all[tid0] : undefined;
  const building = !!st?.indexes.some((i) => i.status === 'building' || i.status === 'new' || i.last_run?.status === 'queued' || i.last_run?.status === 'running');
  const live = useLiveLoad(`search:${indexId ?? 'list'}`, key, (tid) => loadSearch(tid, indexId), building ? 3000 : undefined);
  const tid = live.tenantId;
  const canEdit = access.can('data:manage', 'collection', '*');

  return React.useMemo(() => {
    const go: SearchCtx['go'] = {
      index: (id) => nav(`${base}/search-indexes/${encodeURIComponent(id)}`),
      list: () => nav(`${base}/search-indexes`),
      source: (name) => nav(`${base}/sources/${encodeURIComponent(name)}`),
    };
    const later = (f: () => void) => window.setTimeout(f, 0);

    const fieldsStep = (cols: PgColumn[], v: FormValues): FormField[] => {
      const names = cols.filter((c) => c.type !== 'bytea').map((c) => c.name);
      return [
        { type: 'select', k: 'key', label: 'Key column', val: v.key, opts: names, hint: 'Identifies a row (a code or id). Rows with the same key are one search result.' },
        { type: 'chips', k: 'searchable', label: 'Searchable (matched by words and meaning)', val: v.searchable, opts: cols.filter((c) => /char|text|name/i.test(c.type)).map((c) => c.name), hint: 'Text columns with names, titles, descriptions.' },
        { type: 'chips', k: 'filterable', label: 'Filterable (exact conditions)', val: v.filterable, opts: names, hint: 'Short text, numbers, dates and yes/no columns: governorate, beds, status, date.' },
        { type: 'chips', k: 'returned', label: 'Returned to the agent with each row', val: v.returned, opts: names },
      ];
    };
    const nameStep = (v: FormValues, editing: boolean): FormField[] => [
      ...(editing ? [] : [{ type: 'text', k: 'name', label: 'Index name', val: v.name, hint: 'What agents pass as "index": lower-case letters, digits and _' } as FormField]),
      { type: 'textarea', k: 'description', label: 'What it holds (told to agents)', val: v.description, rows: 2, ph: 'Hospitals and clinics of the Ministry: beds, services, highlights and challenges.' },
      { type: 'textarea', k: 'rows', label: 'Rows to include (optional)', val: v.rows, rows: 2, ph: 'is_operational is true', hint: 'One per line: "column = value", "column != value", "column is true", "column is false", "column is not null".' },
      { type: 'select', k: 'refresh', label: 'Refresh', val: v.refresh, opts: REFRESH.map(([l]) => l), hint: 'Picks up new, changed and deleted rows; unchanged rows are not embedded again.' },
    ];

    const fieldsWizard = (cols: PgColumn[], init: FormValues, finish: (v: FormValues) => Promise<string>, editing: boolean) =>
      d.wizard({
        title: editing ? `Edit index · ${init.name}` : 'New search index',
        steps: ['Fields', editing ? 'Rows and refresh' : 'Name, rows and refresh', 'Review'],
        finishL: editing ? 'Save and rebuild' : 'Create and build',
        initial: init,
        fields: (step, v) =>
          step === 0
            ? fieldsStep(cols, v)
            : step === 1
              ? nameStep(v, editing)
              : [
                  {
                    type: 'kv',
                    label: 'Review',
                    rows: [
                      ['Table', `${v.table}`],
                      ['Key', v.key],
                      ['Searchable', (v.searchable as string[]).join(', ') || '—'],
                      ['Filterable', (v.filterable as string[]).join(', ') || '—'],
                      ['Returned', (v.returned as string[]).join(', ') || '—'],
                      ['Index name', v.name],
                      ['Rows', v.rows || 'All rows'],
                      ['Refresh', v.refresh],
                    ],
                  },
                  { type: 'note', tone: 'info', text: 'The platform reads the table with the read-only login, indexes every row and embeds the searchable text. Large tables take a few minutes.' },
                ],
        validate: (step, v) => {
          if (step === 0) {
            if (!v.key) return 'Choose the key column.';
            if (!(v.searchable as string[]).length) return 'Choose at least one searchable text column.';
          }
          if (step === 1) {
            if (!editing && !/^[a-z][a-z0-9_]{2,40}$/.test(String(v.name ?? ''))) return 'Index name: lower-case letters, digits and _, 3 to 41 characters, starting with a letter.';
            const { error } = parseRowFilters(String(v.rows ?? ''));
            if (error) return error;
          }
          return '';
        },
        finish,
      });

    const values = (v: FormValues, cols: PgColumn[]) => ({
      key: String(v.key),
      fields: fieldsOf(cols, v.searchable, v.filterable, v.returned),
      filters: parseRowFilters(String(v.rows ?? '')).filters,
      description: String(v.description ?? '').trim(),
      schedule_minutes: REFRESH.find(([l]) => l === v.refresh)?.[1] ?? null,
    });

    const a: SearchCtx['a'] = {
      create: () => {
        if (!tid) return;
        void listPgSources(tid)
          .then((p) => p.items)
          .catch(() => [])
          .then((sources) => {
            if (!sources.length) return d.info('New search index', 'Add a PostgreSQL data source first (Data Sources → New data source → PostgreSQL).');
            d.form('New search index · source', [{ type: 'select', k: 'src', label: 'PostgreSQL source', val: sources[0].name, opts: sources.map((s) => s.name) }, { type: 'note', text: 'Next you pick a table; the platform lists the tables this source’s login can read.' }], 'Next', async (v) => {
              const src = sources.find((s) => s.name === v.src);
              if (!src) return 'Choose a source.';
              let tables: string[];
              try {
                const t = await testPgSource(tid, src.id);
                if (!t.ok) return `The connection failed: ${t.message}`;
                tables = t.tables.map((x) => `${x.schema}.${x.name}`);
              } catch (e) {
                return errText(e);
              }
              if (!tables.length) return 'This login cannot read any table.';
              later(() =>
                d.form('New search index · table', [{ type: 'select', k: 'table', label: 'Table or view', val: tables[0], opts: tables }], 'Next', async (v2) => {
                  let cols: PgColumn[];
                  try {
                    cols = (await getPgColumns(tid, src.id, String(v2.table))).columns;
                  } catch (e) {
                    return errText(e);
                  }
                  const keyGuess = cols.find((c) => /(^id$|_id$|_no$|code$|ref)/i.test(c.name))?.name ?? cols[0]?.name ?? '';
                  const sug = suggest(cols, keyGuess);
                  later(() =>
                    fieldsWizard(
                      cols,
                      { table: v2.table, key: keyGuess, ...sug, name: slug(String(v2.table).split('.').pop() ?? ''), description: '', rows: '', refresh: 'Manual' },
                      async (v3) => {
                        try {
                          const ix = await createSearchIndex(tid, { name: String(v3.name), source_id: src.id, table: String(v3.table), ...values(v3, cols) });
                          await live.reload();
                          go.index(ix.id);
                          return '';
                        } catch (e) {
                          return errText(e);
                        }
                      },
                      false,
                    ),
                  );
                  return '';
                }),
              );
              return '';
            });
          });
      },
      edit: (i) => {
        if (!tid) return;
        void getPgColumns(tid, i.source_id, i.table)
          .then((r) => {
            const pick = (p: (f: SearchIndex['fields'][number]) => boolean) => i.fields.filter(p).map((f) => f.name);
            fieldsWizard(
              r.columns,
              { table: i.table, key: i.key, searchable: pick((f) => f.searchable), filterable: pick((f) => f.filterable), returned: pick((f) => f.retrievable), name: i.name, description: i.description, rows: rowFiltersText(i.filters), refresh: refreshL(i.schedule_minutes) },
              async (v) => {
                try {
                  await patchSearchIndex(tid, i.id, values(v, r.columns));
                  await live.reload();
                  return '';
                } catch (e) {
                  return errText(e);
                }
              },
              true,
            );
          })
          .catch((e) => d.info('Edit index', `Could not read the table’s columns: ${errText(e)}`));
      },
      build: (i) => {
        if (!tid) return;
        void buildSearchIndex(tid, i.id)
          .then(() => d.toast(`Building ${i.name}…`))
          .catch((e) => d.info('Build', errText(e)))
          .finally(() => void live.reload());
      },
      remove: (i) =>
        d.confirm('Delete search index', `Delete ${i.name} and its ${i.doc_count} indexed rows? Agents that search it get "unknown index". The source table is not touched.`, [], 'Delete', async () => {
          if (!tid) return;
          try {
            await deleteSearchIndex(tid, i.id);
          } catch (e) {
            return errText(e);
          }
          await live.reload();
          go.list();
        }),
      tryIt: (i) => {
        if (!tid) return;
        const prev = searchStore.get()[tid]?.tries[i.id];
        const filterable = i.fields.filter((f) => f.filterable).map((f) => f.name);
        d.form(
          `Try a search · ${i.name}`,
          [
            { type: 'text', k: 'query', label: 'Words or a question', val: prev?.query ?? '', ph: 'telehealth for remote villages' },
            { type: 'textarea', k: 'filters', label: 'Exact filters (optional)', val: prev?.filters ?? '', rows: 3, ph: `${filterable[0] ?? 'field'} = value`, hint: `One per line: field = value, field > 100, field in a, b. Filterable: ${filterable.join(', ') || 'none'}.` },
            { type: 'select', k: 'top', label: 'Rows to return', val: '5', opts: ['3', '5', '10', '20'] },
          ],
          'Search',
          async (v) => {
            const { filters, error } = parseSearchFilters(String(v.filters ?? ''));
            if (error) return error;
            const query = String(v.query ?? '').trim();
            if (!query && !filters.length) return 'Type words, or at least one filter.';
            put(tid, (s) => void (s.tries[i.id] = { query, filters: String(v.filters ?? '').trim() }));
            try {
              const result = await trySearch(tid, i.id, { query: query || undefined, filters, top: Number(v.top) || 5 });
              put(tid, (s) => void (s.tries[i.id] = { ...s.tries[i.id], result }));
            } catch (e) {
              const msg = errText(e);
              put(tid, (s) => void (s.tries[i.id] = { ...s.tries[i.id], error: msg }));
            }
            return '';
          },
        );
      },
      register: () => {
        if (!tid) return;
        void registerMcp(tid)
          .then((r) => {
            put(tid, (s) => void (s.registered = r));
            d.toast(r.check.status === 'ok' ? 'Registered in KAP; KAP reached the platform.' : 'Registered in KAP, but KAP could not reach the platform.');
          })
          .catch((e) => d.info('Register in KAP', errText(e)));
      },
      createAgent: (i) => nav(`${base}/agents?create=1&index=${encodeURIComponent(i.name)}&about=${encodeURIComponent(i.description)}`),
    };
    return { st, loading: live.loading, error: live.error, now: Date.now(), canEdit, a, go, live: live.on, tid };
  }, [st, live, canEdit, d, nav, base, tid]);
}

export { indexAgentPrompt, labelOf };
