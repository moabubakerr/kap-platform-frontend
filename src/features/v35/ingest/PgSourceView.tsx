/**
 * PostgreSQL data source page (live tenant, platform API): connection settings
 * and last test, the tables from the last test, the datasets exported to KAP,
 * and one dataset opened (route tab `dataset-<id>`) with its preview and runs.
 */
import * as React from 'react';
import {
  AlertTriangle, BarChart3, Bot, CalendarDays, CheckCircle2, CircleDashed, Database as DatabaseIcon, FileText, Layers, ListChecks, Loader2, Lock, Server, Table2, User, XCircle,
} from 'lucide-react';
import { FactsPanel, Split } from '@/components/common/panels';
import { act, fr } from '@/engine/build';
import { ScreenView } from '@/engine/ScreenView';
import type { CardItem, DsStatus, ScreenModel, Section } from '@/engine/types';
import { Button } from '@/components/ui/button';
import { PG_FEATURE_MISSING, type PgDataset, type PgMapping, type PgQueries, type PgRecordDoc, type PgRecords, type PgSource } from '@/api/platformPg';
import { exampleId, mappingRows, mappingSummary } from './pgMapping';
import { agentCta, COST_NOTE, parseCard, recordsRows, recordsSummary } from './pgRecords';
import type { Source } from '@/v35/data/ingest';
import { rel } from './fromKap';
import { srcP } from './logic';
import { datasetOfTab } from './pgActions';
import { pgPreviewStore, pgTestStore, type PreviewState } from './pgLive';
import {
  cellText, countsText, EXPORT_STATUS_LABEL, exportStatus, fmtCount, fmtRowsEstimate, lastRunText, nextRunText, pgOfSource, pgRunId, presetName, previewFiles, scheduleLabel, SSL_HINT, triggerLabel,
} from './pgView';
import type { PgCtx, useIngest } from './useIngest';

type Ctx = ReturnType<typeof useIngest>;

/** Strip above PostgreSQL screens, shown only for a problem: a platform without the feature, or a load error. */
export function PgBanner({ pg }: { pg: PgCtx; quiet?: boolean }) {
  if (!pg.on) return null;
  const missing = !!pg.state?.missing;
  const err = pg.live.error;
  if (!missing && !err) return null;
  const tone = missing ? 'bg-warning-bg text-warning-fg' : 'bg-danger-bg text-danger-fg';
  const text = missing ? PG_FEATURE_MISSING : `Could not load the PostgreSQL sources: ${err}`;
  return (
    <div className={`mb-3 flex items-center gap-3 rounded-sm px-3 py-2 text-[13px] ${tone}`}>
      <span className="flex-1">{text}</span>
      <button type="button" className="font-medium underline" onClick={() => void pg.live.reload()}>
        Refresh
      </button>
    </div>
  );
}

// ------------------------------------------------------------------ preview panel
function PreviewPanel({ ds, st, canRun, onPreview, onRun }: { ds: PgDataset; st: PreviewState | undefined; canRun: boolean; onPreview: () => void; onRun: () => void }) {
  if (!st)
    return (
      <div className="card flex flex-wrap items-center gap-3 px-4 py-3.5 text-[13px] text-ink-muted">
        <span className="flex-1">Preview runs the dataset’s queries on the database and shows the three files before they are exported.</span>
        <Button size="sm" variant="outline" onClick={onPreview}>
          Preview
        </Button>
      </div>
    );
  if (st.loading)
    return (
      <div className="card flex items-center gap-2 px-4 py-5 text-[13px] text-ink-muted">
        <Loader2 size={16} className="animate-spin" /> Reading {ds.name} from the database…
      </div>
    );
  if (st.error)
    return (
      <div className="card flex flex-col gap-3 px-4 py-3.5">
        <div className="rounded-sm bg-danger-bg px-3 py-2.5 text-[13px] text-danger-fg">The preview failed: {st.error}</div>
        <div>
          <Button size="sm" variant="outline" onClick={onPreview}>
            Preview again
          </Button>
        </div>
      </div>
    );
  const files = st.data ? previewFiles(st.data) : [];
  const problems = st.data?.problems ?? [];
  return (
    <div className="flex flex-col gap-3">
      {problems.length > 0 && (
        <div className="flex items-start gap-3 rounded-card border border-line-subtle bg-warning-bg px-4 py-3 text-warning-fg">
          <AlertTriangle size={18} className="mt-0.5 flex-none" />
          <div className="flex flex-col gap-1 text-[13px]">
            <div className="font-semibold">
              {problems.length} {problems.length === 1 ? 'problem' : 'problems'} found
            </div>
            <ul className="list-disc pl-4">
              {problems.map((p, i) => (
                <li key={i}>{p}</li>
              ))}
            </ul>
          </div>
        </div>
      )}
      {files.map((f) => (
        <div key={f.file} className="card overflow-hidden">
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line-subtle px-4 py-2.5">
            <span className="font-mono text-[13.5px] font-semibold text-ink-strong">{f.name}</span>
            <span className="text-[13px] text-ink-muted">
              {fmtCount(f.count)} {f.count === 1 ? 'row' : 'rows'} · {f.columns.length} columns
            </span>
          </div>
          <div className="overflow-auto">
            <table className="w-full border-collapse text-[12.5px]">
              <thead>
                <tr className="bg-surface-sunken text-left text-xs text-ink-muted">
                  {f.columns.map((col) => (
                    <th key={col} className="whitespace-nowrap px-3 py-[7px] font-mono font-semibold">
                      {col}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {f.rows.map((r, i) => (
                  <tr key={i} className="border-t border-line-subtle">
                    {f.columns.map((_, j) => (
                      <td key={j} className="max-w-[240px] truncate whitespace-nowrap px-3 py-1.5 text-ink-body" title={cellText(r[j])}>
                        {cellText(r[j]) || <span className="text-ink-subtle">—</span>}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            {!f.rows.length && <div className="p-4 text-center text-[13px] text-ink-muted">No rows.</div>}
          </div>
          {f.more > 0 && <div className="border-t border-line-subtle px-4 py-2 text-[12px] text-ink-muted">First {f.rows.length} rows shown; {fmtCount(f.more)} more are exported.</div>}
        </div>
      ))}
      {!files.length && <div className="card p-4 text-[13px] text-ink-muted">The preview returned no files.</div>}
      <div className="flex flex-wrap items-center gap-2">
        {canRun && (
          <Button size="sm" onClick={onRun}>
            Run now
          </Button>
        )}
        <Button size="sm" variant="outline" onClick={onPreview}>
          Preview again
        </Button>
        <span className="text-[12px] text-ink-muted">
          Previewed {rel(new Date(st.at).toISOString(), Date.now())}.{problems.length ? ' KAP may reject rows with these problems; fix the queries or the data first.' : ' No problems found.'}
        </span>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ column mapping
function SqlBlock({ label, sql }: { label: string; sql: string }) {
  return (
    <details className="group rounded-sm border border-line-subtle">
      <summary className="cursor-pointer select-none px-3 py-2 text-[13px] font-medium text-ink-strong">{label}</summary>
      <pre className="max-h-[360px] overflow-auto whitespace-pre border-t border-line-subtle bg-surface-sunken px-3 py-2.5 font-mono text-[12px] leading-[1.5] text-ink-body">{sql}</pre>
    </details>
  );
}

/** A mapped dataset: the mapping in words and as rows, and the SQL the platform generated (from the dataset or its last preview). */
function MappingPanel({ m, queries }: { m: PgMapping; queries: PgQueries | null | undefined }) {
  return (
    <div className="card flex flex-col gap-3 px-4 py-3.5">
      <p className="text-[13.5px] leading-[1.5] text-ink-body">{mappingSummary(m)}</p>
      <div className="rounded-sm border border-line-subtle">
        {mappingRows(m).map(([k, v]) => (
          <div key={k} className="grid gap-3 border-t border-line-subtle px-3 py-1.5 text-[13px] first:border-t-0" style={{ gridTemplateColumns: '170px minmax(0,1fr)' }}>
            <span className="text-ink-muted">{k}</span>
            <span className={k === 'KAP ids' || k === 'Table' ? 'font-mono text-[12.5px] [overflow-wrap:anywhere]' : '[overflow-wrap:anywhere]'}>{v}</span>
          </div>
        ))}
      </div>
      {queries ? (
        <div className="flex flex-col gap-2">
          <div className="text-[12px] text-ink-muted">The SQL the platform runs for this mapping (read-only; change the mapping with Edit).</div>
          <SqlBlock label="Generated SQL · registry.csv" sql={queries.registry} />
          <SqlBlock label="Generated SQL · observations.csv" sql={queries.observations} />
          {queries.narratives ? <SqlBlock label="Generated SQL · narratives.csv" sql={queries.narratives} /> : null}
        </div>
      ) : (
        <div className="text-[12px] text-ink-muted">Preview the dataset to see the SQL the platform generates from this mapping.</div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ records → documents
/** A records dataset: the setting in words and as rows, and the SQL the platform generated (from its last preview). */
function RecordsPanel({ r, query }: { r: PgRecords; query: string | null | undefined }) {
  return (
    <div className="card flex flex-col gap-3 px-4 py-3.5">
      <p className="text-[13.5px] leading-[1.5] text-ink-body">{recordsSummary(r)}</p>
      <div className="rounded-sm border border-line-subtle">
        {recordsRows(r).map(([k, v]) => (
          <div key={k} className="grid gap-3 border-t border-line-subtle px-3 py-1.5 text-[13px] first:border-t-0" style={{ gridTemplateColumns: '170px minmax(0,1fr)' }}>
            <span className="text-ink-muted">{k}</span>
            <span className={k === 'Table' || k === 'ID column' ? 'font-mono text-[12.5px] [overflow-wrap:anywhere]' : '[overflow-wrap:anywhere]'}>{v}</span>
          </div>
        ))}
      </div>
      {query ? (
        <div className="flex flex-col gap-2">
          <div className="text-[12px] text-ink-muted">The SQL the platform runs for these records (read-only; change the setting with Edit).</div>
          <SqlBlock label="Generated SQL" sql={query} />
        </div>
      ) : (
        <div className="text-[12px] text-ink-muted">Preview the dataset to see the SQL the platform generates.</div>
      )}
    </div>
  );
}

/** One sample record card laid out like a document: title, the field list, then each section under its heading. */
function DocCard({ doc, r }: { doc: PgRecordDoc; r: PgRecords | null | undefined }) {
  const card = parseCard(doc, r);
  const parsed = card.fields.length > 0 || card.sections.length > 0;
  return (
    <article className="card flex flex-col gap-3 px-5 py-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-[15px] font-semibold text-ink-strong [overflow-wrap:anywhere]">{doc.title || '(no title)'}</h3>
        <span className="font-mono text-[11.5px] text-ink-subtle" title="Document key">
          {doc.key}
        </span>
      </div>
      {parsed ? (
        <>
          {card.fields.length > 0 && (
            <dl className="grid gap-x-4 gap-y-1 text-[13px]" style={{ gridTemplateColumns: 'minmax(110px,max-content) minmax(0,1fr)' }}>
              {card.fields.map(([k, v], i) => (
                <React.Fragment key={i}>
                  <dt className="text-ink-muted">{k}</dt>
                  <dd className="text-ink-body [overflow-wrap:anywhere]">{v || <span className="text-ink-subtle">—</span>}</dd>
                </React.Fragment>
              ))}
            </dl>
          )}
          {card.sections.map((s, i) => (
            <section key={i} className="flex flex-col gap-1">
              <h4 className="text-[13px] font-semibold text-ink-strong">{s.label}</h4>
              <p className="max-h-[220px] overflow-auto whitespace-pre-wrap text-[13px] leading-[1.55] text-ink-body">{s.body || <span className="text-ink-subtle">Empty</span>}</p>
            </section>
          ))}
          {card.rest && <p className="whitespace-pre-wrap text-[12.5px] text-ink-muted">{card.rest}</p>}
        </>
      ) : (
        <p className="max-h-[320px] overflow-auto whitespace-pre-wrap text-[13px] leading-[1.55] text-ink-body">{doc.text}</p>
      )}
    </article>
  );
}

function RecordsPreviewPanel({ ds, st, canRun, onPreview, onRun }: { ds: PgDataset; st: PreviewState | undefined; canRun: boolean; onPreview: () => void; onRun: () => void }) {
  if (!st)
    return (
      <div className="card flex flex-wrap items-center gap-3 px-4 py-3.5 text-[13px] text-ink-muted">
        <span className="flex-1">Preview reads the table and shows up to five sample documents as KAP will get them, before anything is exported.</span>
        <Button size="sm" variant="outline" onClick={onPreview}>
          Preview
        </Button>
      </div>
    );
  if (st.loading)
    return (
      <div className="card flex items-center gap-2 px-4 py-5 text-[13px] text-ink-muted">
        <Loader2 size={16} className="animate-spin" /> Reading {ds.records?.table ?? ds.name} and writing sample documents…
      </div>
    );
  if (st.error)
    return (
      <div className="card flex flex-col gap-3 px-4 py-3.5">
        <div className="rounded-sm bg-danger-bg px-3 py-2.5 text-[13px] text-danger-fg">The preview failed: {st.error}</div>
        <div>
          <Button size="sm" variant="outline" onClick={onPreview}>
            Preview again
          </Button>
        </div>
      </div>
    );
  const docs = st.data?.documents;
  const sample = (docs?.sample ?? []).slice(0, 5);
  const problems = st.data?.problems ?? [];
  return (
    <div className="flex flex-col gap-3">
      <div className="card flex flex-wrap items-baseline gap-x-4 gap-y-1 px-4 py-3 text-[13px]">
        <span className="font-semibold text-ink-strong">
          {fmtCount(docs?.count ?? 0)} {docs?.count === 1 ? 'document' : 'documents'}
        </span>
        <span className="text-ink-muted">{sample.length ? `The first ${sample.length} shown below.` : 'No sample documents.'}</span>
      </div>
      {problems.length > 0 && (
        <div className="flex items-start gap-3 rounded-card border border-line-subtle bg-warning-bg px-4 py-3 text-warning-fg">
          <AlertTriangle size={18} className="mt-0.5 flex-none" />
          <div className="flex flex-col gap-1 text-[13px]">
            <div className="font-semibold">
              {problems.length} {problems.length === 1 ? 'problem' : 'problems'} found
            </div>
            <ul className="list-disc pl-4">
              {problems.map((p, i) => (
                <li key={i}>{p}</li>
              ))}
            </ul>
          </div>
        </div>
      )}
      <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(320px,1fr))' }}>
        {sample.map((d) => (
          <DocCard key={d.key} doc={d} r={ds.records} />
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {canRun && (
          <Button size="sm" onClick={onRun}>
            Run now
          </Button>
        )}
        <Button size="sm" variant="outline" onClick={onPreview}>
          Preview again
        </Button>
        <span className="text-[12px] text-ink-muted">
          Previewed {rel(new Date(st.at).toISOString(), Date.now())}. {COST_NOTE}
        </span>
      </div>
    </div>
  );
}

/** After a successful run of a records dataset: create an agent that searches its collection. */
export function AgentCtaCard({ c, cta }: { c: Ctx; cta: NonNullable<ReturnType<typeof agentCta>> }) {
  return (
    <div className="card flex flex-wrap items-center gap-3 border-l-[3px] border-l-brand px-4 py-3.5">
      <Bot size={20} className="flex-none text-brand" strokeWidth={1.75} />
      <div className="min-w-[220px] flex-1">
        <div className="text-[13.5px] font-semibold text-ink-strong">{cta.text}</div>
        <div className="text-[12.5px] text-ink-muted">{cta.how}</div>
      </div>
      {c.go.agents && (
        <Button size="sm" onClick={() => c.go.agents!(cta.collection)}>
          Open Agents
        </Button>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ page
/** Connection (left) and the tables the user can read (right). */
function connectionSection(s: PgSource, st: Source['st'], tests: ReturnType<typeof pgTestStore.get>): Section {
  const t = s.last_test;
  const r = tests[s.id];
  const now = Date.now();
  return {
    custom: (
      <Split>
        <FactsPanel
          title="Connection"
          facts={[
            {
              icon: t ? (t.ok ? CheckCircle2 : XCircle) : CircleDashed,
              tone: t ? (t.ok ? 'var(--success)' : 'var(--danger)') : 'var(--neutral-500)',
              label: 'Last test',
              value: t ? (t.ok ? 'Connected' : 'Failed') : srcP(st)[1],
              sub: t ? `${t.message}${t.at ? ` · ${rel(t.at, now)}` : ''}` : 'Run Test connection',
            },
            { icon: Server, tone: 'var(--info)', label: 'Server', value: `${s.host}:${s.port}`, mono: true },
            { icon: DatabaseIcon, label: 'Database', value: s.database, mono: true },
            { icon: User, tone: 'var(--neutral-500)', label: 'User', value: s.username, mono: true, sub: s.password_set ? 'Password stored by the platform, never displayed' : 'No password set' },
            { icon: Lock, tone: 'var(--neutral-500)', label: 'SSL mode', value: s.sslmode, sub: SSL_HINT[s.sslmode] },
            { icon: CalendarDays, tone: 'var(--neutral-500)', label: 'Created', value: rel(s.created_at, now), sub: s.updated_at !== s.created_at ? `Changed ${rel(s.updated_at, now)}` : undefined },
          ]}
        />
        <section className="card flex flex-col">
          <div className="flex items-center gap-2 px-5 pb-2 pt-5">
            <h3 className="m-0 text-[15px] font-semibold text-ink-strong">Tables it can read</h3>
            {r?.ok && <span className="rounded-full bg-surface-sunken px-2 text-[12px] tabular-nums text-ink-muted">{r.tables.length}</span>}
          </div>
          {!r ? (
            <div className="px-5 pb-6 pt-2 text-[13px] text-ink-muted">Run Test connection to list them.</div>
          ) : !r.ok ? (
            <div className="px-5 pb-6 pt-2 text-[13px] text-danger-fg">The last test failed: {r.message}</div>
          ) : !r.tables.length ? (
            <div className="px-5 pb-6 pt-2 text-[13px] text-ink-muted">The user cannot read any table.</div>
          ) : (
            <ul className="m-0 max-h-[340px] list-none overflow-auto p-0">
              {r.tables.map((x) => (
                <li key={`${x.schema}.${x.name}`} className="flex items-center gap-3 border-t border-line-subtle px-5 py-2.5">
                  <Table2 size={15} className="flex-none text-ink-muted" />
                  <span className="min-w-0 flex-1 truncate font-mono text-[13px] text-ink-strong">
                    <span className="text-ink-muted">{x.schema}.</span>
                    {x.name}
                  </span>
                  <span className="flex-none text-[12px] tabular-nums text-ink-muted">{fmtRowsEstimate(x.rows_estimate)} rows</span>
                </li>
              ))}
            </ul>
          )}
          {r?.ok && <div className="mt-auto border-t border-line-subtle px-5 py-2.5 text-[11.5px] text-ink-muted">From the test {rel(new Date(r.at).toISOString(), now)} · row counts are estimates</div>}
        </section>
      </Split>
    ),
  };
}

const exportTone = (st: string): DsStatus => (exportStatus(st) === 'Succeeded' ? 'approved' : exportStatus(st) === 'Failed' ? 'rejected' : 'submitted');

/** The datasets exported from this database, as cards. */
function datasetsSection(c: Ctx, datasets: PgDataset[], selId: string | null): Section {
  const A = c.pg.a;
  const now = Date.now();
  return {
    title: 'Datasets',
    badge: String(datasets.length),
    empty: 'No datasets yet. Create one to export data from this database to KAP.',
    cards: datasets.map((x): CardItem => {
      const rec = x.preset === 'records';
      const table = x.preset === 'mapped' ? x.mapping?.table : rec ? x.records?.table : undefined;
      return {
        key: `ds:${x.id}`,
        title: x.name,
        sub: x.id === selId ? 'Open below' : table ? `From table ${table}` : x.preset === 'scai_indicators' ? (x.published_only ? 'Published indicators only' : 'All indicators') : 'Three SQL queries',
        tag: presetName(x.preset),
        icon: rec ? FileText : BarChart3,
        accent: rec ? 'var(--info)' : 'var(--success)',
        figures: [
          { k: 'Schedule', v: scheduleLabel(x.schedule_minutes) },
          { k: 'Last run', v: x.last_run ? (x.last_run.finished_at ? rel(x.last_run.finished_at, now) : 'Running') : 'Never' },
        ],
        chips: [x.collection_name],
        facts: x.schedule_minutes ? [{ k: 'Next run', v: nextRunText(x.next_run_at, now) }] : [],
        status: x.last_run ? [exportTone(x.last_run.status), EXPORT_STATUS_LABEL[x.last_run.status] ?? x.last_run.status] : ['draft', 'Not run yet'],
        acts: c.canRun ? [act('Run now', () => A.runDataset(x.id), 'primary')] : [],
        onClick: () => A.openDataset(x.id),
      };
    }),
  };
}

function datasetSections(c: Ctx, s: PgSource, x: PgDataset, preview: PreviewState | undefined): Section[] {
  const A = c.pg.a;
  const now = Date.now();
  const runs = (c.pg.state?.exports ?? []).filter((r) => r.dataset_id === x.id);
  const k = x.kap;
  const records = x.preset === 'records';
  const cta = agentCta(x, runs);
  return [
    ...(cta ? [{ custom: <AgentCtaCard c={c} cta={cta} /> } as Section] : []),
    {
      group: `Dataset · ${x.name}`,
      form: true,
      sacts: [
        ...(c.canRun ? [act('Run now', () => A.runDataset(x.id), 'primary')] : []),
        ...(c.canData ? [act('Edit', () => A.editDataset(x.id)), act('Delete', () => A.deleteDataset(x.id))] : []),
        act('Close', () => c.go.source(s.name)),
      ],
      rows: [
        fr(
          'Mapping',
          presetName(x.preset),
          x.preset === 'scai_indicators'
            ? 'Built-in mapping for the Ask AI database'
            : x.preset === 'mapped'
              ? 'Columns of one table; the platform writes the SQL (see Column mapping below)'
              : records
                ? 'Each row of one table becomes a document agents can search (see Records below)'
                : 'Custom SQL: registry, observations and narratives queries',
        ),
        ...(x.preset === 'scai_indicators'
          ? [fr('Only published indicators', x.published_only ? 'Yes' : 'No')]
          : x.preset === 'mapped'
            ? [fr('Table', x.mapping?.table ?? '—', x.mapping ? `KAP ids look like ${exampleId(x.mapping)}` : 'The platform did not return the mapping')]
            : records
              ? [fr('Table', x.records?.table ?? '—', x.records ? `Documents titled ${x.records.title}` : 'The platform did not return the records setting')]
              : [fr('Queries', ['registry', 'observations', ...(x.queries?.narratives ? ['narratives'] : [])].join(', '), 'Shown in Edit')]),
        fr(
          'Target collection',
          x.collection_name,
          k?.provisioned_at
            ? records
              ? 'KAP document collection; agents search it with hybrid_search (Business Data → collection)'
              : 'KAP indicator collection; agents read it with indicator tools such as find_indicator'
            : `Created in KAP at the first run${records ? ' as a document collection agents can search' : ''}`,
          k?.collection_id ? [act('Open', () => c.go.collection(x.collection_name))] : [],
        ),
        fr('KAP connector and pipeline', `${k?.connector ?? `${x.collection_name}_pg`} · ${k?.pipeline ?? `${x.collection_name}_pipeline`}`, k?.provisioned_at ? `Created ${rel(k.provisioned_at, now)}` : 'Not created yet', [
          ...(k?.connector && k.provisioned_at ? [act('Open connector', () => c.go.source(k.connector))] : []),
          ...(k?.pipeline && k.provisioned_at ? [act('Open pipeline', () => c.go.pipe(k.pipeline))] : []),
        ]),
        fr('Schedule', scheduleLabel(x.schedule_minutes), x.schedule_minutes ? nextRunText(x.next_run_at, now) : 'Runs only when started by hand'),
        fr('Last run', lastRunText(x, now), '', x.last_run ? [act('Open run', () => c.go.run(pgRunId(x.last_run!.id)))] : []),
      ],
    },
    ...(x.preset === 'mapped' && x.mapping ? [{ title: 'Column mapping', custom: <MappingPanel m={x.mapping} queries={preview?.data?.queries ?? x.queries} /> } as Section] : []),
    ...(records && x.records ? [{ title: 'Records', custom: <RecordsPanel r={x.records} query={preview?.data?.query} /> } as Section] : []),
    records
      ? {
          title: 'Sample documents',
          custom: <RecordsPreviewPanel ds={x} st={preview} canRun={c.canRun} onPreview={() => A.previewDataset(x.id)} onRun={() => A.runDataset(x.id)} />,
        }
      : {
          title: 'Preview',
          custom: <PreviewPanel ds={x} st={preview} canRun={c.canRun} onPreview={() => A.previewDataset(x.id)} onRun={() => A.runDataset(x.id)} />,
        },
    {
      title: 'Export runs',
      badge: String(runs.length),
      custom: !runs.length ? (
        <div className="card px-5 py-8 text-center text-[13px] text-ink-muted">No export runs yet.</div>
      ) : (
        <ul className="card m-0 list-none p-0">
          {runs.map((r, i) => {
            const st = exportStatus(r.status);
            return (
              <li key={r.id}>
                <button type="button" onClick={() => c.go.run(pgRunId(r.id))} className={`flex w-full items-center gap-3 px-5 py-3 text-left hover:bg-surface-hover ${i ? 'border-t border-line-subtle' : ''}`}>
                  {st === 'Succeeded' ? <CheckCircle2 size={16} className="flex-none text-success" /> : st === 'Failed' ? <XCircle size={16} className="flex-none text-danger-fg" /> : <CircleDashed size={16} className="flex-none text-info" />}
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13.5px] font-semibold text-ink-strong">
                      {countsText(r.counts)} <span className="font-normal text-ink-muted">{records ? 'documents' : 'exported'}</span>
                    </span>
                    <span className="ellipsis block text-[12px] text-ink-muted">
                      {EXPORT_STATUS_LABEL[r.status] ?? r.status} · {triggerLabel(r.trigger)} · <span className="font-mono">{pgRunId(r.id)}</span>
                    </span>
                    {r.error && <span className="ellipsis block text-[12px] text-danger-fg">{r.error}</span>}
                  </span>
                  <span className="flex-none text-[12px] text-ink-muted">{rel(r.created_at, now)}</span>
                </button>
              </li>
            );
          })}
        </ul>
      ),
    },
  ];
}

export function pgSourceModel(c: Ctx, s: Source, src: PgSource, tab: string | undefined, tests: ReturnType<typeof pgTestStore.get>, previews: ReturnType<typeof pgPreviewStore.get>): ScreenModel {
  const datasets = (c.pg.state?.datasets ?? []).filter((d) => d.source_id === src.id);
  const dsId = datasetOfTab(tab);
  const sel = dsId ? datasets.find((d) => d.id === dsId) ?? null : null;
  const A = c.pg.a;
  const exports = (c.pg.state?.exports ?? []).filter((r) => datasets.some((d) => d.id === r.dataset_id));
  const failed = exports.filter((r) => exportStatus(r.status) === 'Failed').length;
  const r = tests[src.id];
  const sections: Section[] = [connectionSection(src, s.st, tests), datasetsSection(c, datasets, sel?.id ?? null)];
  if (dsId && !sel) sections.push({ callout: 'This dataset no longer exists. It may have been deleted.' });
  if (sel) sections.push(...datasetSections(c, src, sel, previews[sel.id]));
  return {
    head: {
      title: s.id,
      icon: DatabaseIcon,
      status: srcP(s.st),
      sub: `PostgreSQL · ${src.host}:${src.port} / ${src.database}`,
      acts: c.canData ? [act('Test connection', () => A.testSource(src.id)), act('Edit', () => A.editSource(src.id)), act('Delete', () => A.deleteSource(src.id), 'ghost')] : [],
      add: c.canData ? act('New dataset', () => A.addDataset(src.id), 'primary') : undefined,
      stats: [
        { k: 'Datasets', v: String(datasets.length), c: 'var(--brand)', icon: Layers },
        { k: 'Readable tables', v: r?.ok ? String(r.tables.length) : '—', c: 'var(--info)', icon: Table2 },
        { k: 'Exports', v: String(exports.length), c: 'var(--success)', icon: ListChecks },
        { k: 'Failed exports', v: String(failed), c: failed ? 'var(--danger)' : 'var(--neutral-500)', icon: XCircle },
      ],
    },
    sections,
  };
}

/** The data source page for a PostgreSQL source (`SourcePage` routes here). */
export function PgSourceView({ c, s, tab }: { c: Ctx; s: Source; tab: string | undefined }) {
  const tests = pgTestStore.use();
  const previews = pgPreviewStore.use();
  const ref = pgOfSource(s);
  const src = ref ? c.pg.state?.sources.find((x) => x.id === ref.id) : undefined;
  return (
    <>
      <PgBanner pg={c.pg} />
      {src ? <ScreenView model={pgSourceModel(c, s, src, tab, tests, previews)} /> : null}
    </>
  );
}

/** Dataset name for the breadcrumb of a PostgreSQL source page. */
export function pgCrumb(c: Ctx, tab: string | undefined): string | undefined {
  const id = datasetOfTab(tab);
  return id ? c.pg.state?.datasets.find((d) => d.id === id)?.name : undefined;
}
