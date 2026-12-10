/**
 * Business Data Hub screens for a live tenant (sandbox): the same screens as
 * `build.ts`, with KAP's records, KAP writes and lazy, paged lists. What KAP
 * has no field for shows '—' and says so; what only the console keeps
 * (access grants and policies, classification, relationship types) is marked
 * session-only where it is shown or changed.
 */
import * as React from 'react';
import { AlertTriangle, BarChart3, Bot, CalendarDays, CheckCircle2, CircleDashed, Columns3, Database, Eye, FileText, History, ListTree, Loader, Plug, Search, Shapes, ShieldCheck, Table2, Workflow, XCircle } from 'lucide-react';
import { ChecksList, FactsPanel, LinkList, Split, type CheckItem, type PanelFact } from '@/components/common/panels';
import { act, cell, fr } from '@/engine/build';
import type { FormField, FormValues } from '@/engine/dialogs';
import type { Action, CardItem, DsStatus, PageHead, Row, ScreenModel, Section } from '@/engine/types';
import { SearchCard, type SearchInfo } from './CollectionParts';
import { EntityTypeCards, type EntityTypeItem } from './EntityParts';
import {
  accessSections, COLLECTION_TABS, DATASET_TABS, datasetScreen, denied, derive, DOCUMENT_TABS, documentResults, documentScreen, documentsScreen, dsPill, entitiesScreen, ENTITY_TABS, fmt, openRow,
  type EntitiesView, type Hub, type LiveHub,
} from './build';
import {
  ENTITY_OFF, MAX_DOCS, SYNC_OPTS, ago, bytes, checkCollection, checkEntityTypeName, checkObservation, collectionOfDataset, collectionsUsingType, docIds, docIdOf, kindOf, obsKey, obsSource, obsStatus, obsValue, pageKey, periodLabel,
  procStatus, schemaWithAttr, schemaWithoutAttr, stateLabel, chatModels, collectionSearch, defaultChat, GROUP_FILES, searchFix,
  type CollectionForm, type KapCache, type KapCollection, type KapFile, type KapObservation,
} from './fromKap';
import { checkSearchSettings, DEPTH_MAX, DEPTH_MIN, FALLBACK_TYPE, hasSummaryTask, PREFERRED_TYPE, searchSettingsOf, type SearchSettings } from './search';
import type { UdFilters } from './session';

const enc = encodeURIComponent;
const tabsOf = (T: [string, string][]) => T.map(([value, label]) => ({ value, label }));
const plural = (n: number, one: string, many: string) => `${fmt(n)} ${n === 1 ? one : many}`;
const day = (iso: string | null | undefined) => (iso ? iso.slice(0, 10) : '—');

/** Shown while the first KAP load runs (the banner says so). */
const loading = (title: string): ScreenModel => ({ head: { title }, sections: [] });

export const SESSION_ACCESS = 'Groups, grants and access policies here are kept in this console only (session). KAP applies its own roles and resource grants.';

const kapColl = (lv: LiveHub, name: string) => lv.cache.collections.find((c) => c.name === name) ?? null;
const pstPill = (pst: string, label: string): [DsStatus, string] => [pst === 'Failed' ? 'rejected' : pst === 'Completed' ? 'approved' : pst === 'Processing' ? 'submitted' : 'draft', label];

/** Status pill of a collection: observations to review, failed or processing files. */
export function collectionStatus(lv: LiveHub, k: KapCollection): [DsStatus, string] {
  const C = lv.cache;
  if (kindOf(k, C.pipelines) === 'indicators') {
    const o = C.obsTotal[k.id];
    if (!o) return ['draft', '—'];
    return !o.total ? ['draft', 'Empty'] : o.review ? ['hold', `${fmt(o.review)} to review`] : ['approved', 'Ready'];
  }
  const n = C.fileTotal[k.id];
  const s = C.fileStates[k.id];
  if (n == null) return ['draft', '—'];
  if (!n) return ['draft', 'Empty'];
  if (!s) return ['draft', '—'];
  return s.failed ? ['hold', `${fmt(s.failed)} failed`] : s.busy ? ['submitted', `${fmt(s.busy)} processing`] : ['approved', 'Ready'];
}


// ================================================================== collection create / edit
export const YES_NO = ['Yes', 'No'];

/** The Search section of the collection form (document collections). */
export function searchFields(C: KapCache, k: KapCollection | null): FormField[] {
  const s = searchSettingsOf(k?.entity, defaultChat(C), !k);
  const types = C.entityTypes.map((e) => e.name);
  const models = chatModels(C);
  const noSummary = (C.pipelines ?? []).filter((p) => p.kind === 'document' && !hasSummaryTask(p.stages)).map((p) => p.name);
  return [
    { k: 'search', label: 'Make this collection searchable by agents', type: 'select', opts: YES_NO, val: s.on ? 'Yes' : 'No', hint: 'No: KAP does not group or summarize the files, and hybrid_search fails on this collection.' },
    { k: 'entityType', label: 'Entity type', type: 'chips', opts: [...new Set([...(s.typeRef ? [s.typeRef] : []), ...types])], val: s.typeRef ? [s.typeRef] : [], hint: `None chosen: automatic (${PREFERRED_TYPE} when it exists, else another generic type, else KAP gets a new type ${FALLBACK_TYPE.name}). KAP groups a collection under one type: with several chosen, the first is written to KAP.` },
    { k: 'depth', label: 'Group by folder · depth', type: 'num', val: String(s.depth), hint: `${DEPTH_MIN}–${DEPTH_MAX}. Depth 1: one group per top folder (samples/report.pdf → group "samples"). Per-file grouping needs a KAP template variable that is not documented yet, so it is not offered.` },
    { k: 'root', label: 'Collection root', type: 'text', val: s.root, hint: 'Folders are counted from here, relative to the data source prefix. "/" = the whole collection.' },
    models.length
      ? { k: 'model', label: 'Summary model', type: 'select', opts: [...new Set([s.model, ...models])], val: s.model, hint: 'Chat model provider that writes the group summaries.' }
      : { k: 'model', label: 'Summary model', type: 'text', val: s.model, hint: 'Name of a chat model provider (the list could not be read).' },
    { k: 'prompt', label: 'Summary prompt', type: 'textarea', rows: 4, val: s.prompt, hint: 'Used for the initial, refine and merge steps of the summary.' },
    ...(noSummary.length ? [{ type: 'note', tone: 'warn', text: `These document pipelines have no summary step: ${noSummary.join(', ')}. A collection that uses one is not searchable until it has one (Fix on the collection page, or edit the pipeline).` } as FormField] : []),
  ];
}

/** Search settings from the collection form's values. */
export function searchOfValues(v: FormValues): SearchSettings {
  return {
    on: v.search !== 'No',
    // KAP keeps one entity_type_ref per collection: the first chosen type; none chosen = automatic
    typeRef: Array.isArray(v.entityType) ? String(v.entityType[0] ?? '') : String(v.entityType ?? ''),
    root: String(v.root ?? '/').trim() || '/',
    depth: Number(String(v.depth ?? '1').trim() || '1'),
    model: String(v.model ?? '').trim(),
    prompt: String(v.prompt ?? '').trim(),
  };
}

/** `preset.connector`: opened from a data source ("Create collection from this source"). */
export function collectionForm(h: Hub, k: KapCollection | null, preset: { connector?: string } = {}) {
  const lv = h.live!;
  const C = lv.cache;
  const conns0 = k?.connectors ?? (preset.connector ? [preset.connector] : C.connectors?.length === 1 ? [C.connectors[0].name] : []);
  const fields: FormField[] = [
    ...(k ? [] : [{ k: 'name', label: 'Name', type: 'text', ph: 'e.g. supplier_contracts', hint: '4–32 letters, digits and underscores. Agents refer to collections by name.' } as FormField]),
    C.connectors
      ? { k: 'connectors', label: 'Data sources', type: 'chips', opts: C.connectors.map((c) => c.name), val: conns0, hint: 'Where the files come from.' }
      : { k: 'connectors', label: 'Data sources', type: 'text', val: conns0.join(', '), hint: 'Data source names, separated by commas (the list could not be read).' },
    C.pipelines
      ? { k: 'pipeline', label: 'Pipeline', type: 'select', opts: C.pipelines.map((p) => p.name), val: k?.pipeline_ref ?? C.pipelines[0]?.name, hint: 'How the files are processed: a document pipeline indexes files; an indicator pipeline loads indicator values.' }
      : { k: 'pipeline', label: 'Pipeline', type: 'text', val: k?.pipeline_ref ?? '', hint: 'Name of a KAP pipeline (the pipeline list could not be read).' },
    { k: 'sync', label: 'Files with the same path from two data sources', type: 'select', opts: SYNC_OPTS, val: k?.sync_strategy ?? 'unique_name', labels: { unique_name: 'Keep both', overwrite: 'Keep the latest only' } },
    ...searchFields(C, k),
    ...(k ? [{ type: 'note', tone: 'info', text: 'Changing the search settings processes the collection’s files again.' } as FormField] : []),
  ];
  h.ui.form(k ? `Edit collection · ${k.name}` : 'Create collection', fields, k ? 'Save' : 'Create', (v) => {
    const pipeline = String(v.pipeline ?? '').trim();
    const doc = kindOf({ ...(k ?? ({} as KapCollection)), pipeline_ref: pipeline }, C.pipelines) === 'document';
    const f: CollectionForm = {
      name: k ? k.name : String(v.name ?? '').trim(),
      pipeline,
      connectors: Array.isArray(v.connectors) ? v.connectors : String(v.connectors ?? '').split(',').map((s) => s.trim()).filter(Boolean),
      sync: String(v.sync ?? ''),
      // indicator collections: no document search; a new one gets no entity block, an edited one keeps its own
      ...(doc ? { search: searchOfValues(v) } : k ? {} : { entity: ENTITY_OFF }),
    };
    const err = checkCollection(f, !k, C.collections.map((c) => c.name)) || (f.search ? checkSearchSettings(f.search) : '');
    if (err) return err;
    if (k) return lv.updateCollection(k.name, f);
    // a new collection: open it, where "Process files now" and "Create agent" are the next steps
    return lv.createCollection(f).then((e) => {
      if (!e) setTimeout(() => h.ui.go(`collections/${enc(f.name ?? '')}`), 0);
      return e;
    });
  });
}

/** "Fix": confirm the changes that make a document collection searchable by agents, then send them. */
export function fixSearchConfirm(h: Hub, k: KapCollection) {
  const lv = h.live!;
  const fx = searchFix(lv.cache, k);
  if (fx.err) return h.ui.confirm(`Make ${k.name} searchable by agents`, fx.err, [], 'Close', () => {});
  const items: { a: string; b?: string; c?: string }[] = [
    ...(fx.createType ? [{ a: fx.typeRef, b: 'New entity type', c: FALLBACK_TYPE.description }] : []),
    ...(fx.stages ? [{ a: k.pipeline_ref, b: 'Pipeline', c: `Add a summarize step (summary task, ${defaultChat(lv.cache)}) before embedding. Parser routes and other stages are kept.` }] : []),
    ...fx.others.map((n) => ({ a: n, b: 'Also reprocessed', c: `Uses pipeline ${k.pipeline_ref}` })),
    ...(fx.entity ? [{ a: k.name, b: 'Collection', c: `Group documents by folder (depth ${(fx.entity.boundary as { folder_depth?: number })?.folder_depth ?? 1}) as ${fx.typeRef}, summaries by ${(fx.entity.summary as { model_ref?: string })?.model_ref}` }] : []),
  ];
  const body = `KAP accepts these changes and reprocesses the files.${fx.stages ? ` Changing a pipeline reprocesses every collection that uses it${fx.others.length ? `: ${fx.others.length} other collection${fx.others.length === 1 ? '' : 's'} listed below` : ''}.` : ''}`;
  h.ui.confirm(`Make ${k.name} searchable by agents?`, body, items, 'Apply in KAP', () => lv.fixSearch(k.name));
}

/** Whether agents can search a document collection (with Fix), its document groups and embedding model. */
export function searchInfo(h: Hub, k: KapCollection): SearchInfo {
  const lv = h.live!;
  const { status, groups, sampled } = collectionSearch(lv.cache, k);
  const pipe = lv.cache.pipelines?.find((p) => p.name === k.pipeline_ref) ?? null;
  return {
    ok: status.ok,
    missing: status.missing,
    fix: !status.ok && h.acc.canData && status.summary !== null ? { l: 'Fix', f: () => fixSearchConfirm(h, k) } : undefined,
    grouping: !!k.entity?.enabled,
    groups: groups.ids,
    groupsNote: [
      sampled ? `From the folders of the first ${fmt(GROUP_FILES)} files` : '',
      groups.rootFiles ? `${fmt(groups.rootFiles)} file${groups.rootFiles === 1 ? '' : 's'} directly in the root` : '',
      groups.outside ? `${fmt(groups.outside)} outside the collection root` : '',
    ].filter(Boolean).join(' · '),
    embedding: pipe?.embedding_model_ref || undefined,
    pipeline: k.pipeline_ref,
  };
}

/** Counts of a collection: its contents and what needs attention. */
function countsOf(lv: LiveHub, k: KapCollection) {
  const C = lv.cache;
  if (kindOf(k, C.pipelines) === 'indicators') {
    const o = C.obsTotal[k.id];
    return { kind: 'indicators' as const, total: o?.total ?? null, unit: 'observations', attention: o?.review ?? null, attentionL: 'Need review', busy: null as number | null };
  }
  const s = C.fileStates[k.id];
  return { kind: 'document' as const, total: C.fileTotal[k.id] ?? null, unit: 'files', attention: s?.failed ?? null, attentionL: 'Failed', busy: s?.busy ?? null };
}
const num = (n: number | null) => (n == null ? '—' : fmt(n));

// ================================================================== COLLECTIONS
export function liveCollectionsScreen(h: Hub): ScreenModel {
  const x = derive(h);
  const { D, acc, ui } = h;
  const lv = h.live!;
  const list = D.collections.filter((c) => acc.canRead(c.id)).flatMap((c) => {
    const k = kapColl(lv, c.id);
    return k ? [{ c, k, n: countsOf(lv, k) }] : [];
  });
  const sum = (f: (n: (typeof list)[number]['n']) => number | null) => list.reduce((a, y) => a + (f(y.n) ?? 0), 0);
  return {
    head: {
      title: 'Collections',
      icon: Database,
      add: acc.canData ? act('Create collection', () => collectionForm(h, null), 'primary') : undefined,
      stats: list.length
        ? [
            { k: 'Collections', v: fmt(list.length), c: 'var(--brand)', icon: Database },
            { k: 'Files', v: fmt(sum((n) => (n.kind === 'document' ? n.total : 0))), c: 'var(--info)', icon: FileText },
            { k: 'Observations', v: fmt(sum((n) => (n.kind === 'indicators' ? n.total : 0))), c: 'var(--success)', icon: BarChart3 },
            { k: 'Need attention', v: fmt(sum((n) => n.attention)), c: sum((n) => n.attention) ? 'var(--warning)' : 'var(--neutral-500)', icon: AlertTriangle, sub: 'Failed files and values to review' },
          ]
        : undefined,
    },
    sections: [
      {
        empty: lv.cache.loaded ? 'No collections you can open.' : 'Loading collections…',
        cards: list.map(({ c, k, n }): CardItem => {
          const ags = x.agentsOf(c.id);
          const ind = n.kind === 'indicators';
          return {
            key: `c:${c.id}`,
            title: c.id,
            sub: c.desc || (ind ? 'Indicator observations' : 'Documents'),
            tag: ind ? 'Indicators' : 'Documents',
            icon: ind ? BarChart3 : FileText,
            accent: ind ? 'var(--success)' : 'var(--info)',
            figures: [
              { k: ind ? 'Observations' : 'Files', v: num(n.total) },
              { k: n.attentionL, v: num(n.attention) },
              { k: 'Agents', v: String(ags.length) },
            ],
            chips: ags,
            status: collectionStatus(lv, k),
            onClick: () => ui.go(`collections/${enc(c.id)}`),
          };
        }),
      },
    ],
  };
}

// ------------------------------------------------------------------ files of a collection (paged)
function fileRow(h: Hub, f: KapFile, kind: 'indicators' | 'document'): Row {
  const lv = h.live!;
  const id = docIdOf(lv.cache, f.id) ?? f.name;
  const pst = procStatus(f.state, kind);
  const open = kind === 'document' ? () => h.ui.go(`unstructured/${enc(id)}`) : undefined;
  const acts: Action[] = [
    ...(open ? [act('Open', open)] : []),
    act('Download', () => lv.download(id)),
    ...(h.acc.canData ? [act('Reprocess', () => reprocessConfirm(h, id, f)), act('Delete', () => deleteFileConfirm(h, id, f, false), 'ghost')] : []),
  ];
  return {
    key: `f:${f.id}`,
    cells: [
      cell(f.name, { m: true, sub: f.source_path }),
      cell((f.file_type || '—').toUpperCase()),
      cell(bytes(f.size_bytes)),
      cell('', { p: pstPill(pst, stateLabel(f.state)) }),
      cell(f.current_version_number != null ? `v${f.current_version_number}` : '—', { sub: f.version_count > 1 ? `${f.version_count} versions` : '' }),
      cell(ago(f.content_changed_at ?? f.updated_at)),
    ],
    acts,
    onClick: open,
  };
}

function reprocessConfirm(h: Hub, id: string, f: KapFile) {
  h.ui.confirm(`Reprocess ${f.name}?`, "The collection's pipeline runs again: from parsing when a version is stored, otherwise from ingest. The content is not changed and no new version is created.", [], 'Reprocess', () => h.live!.reprocessFile(id));
}

function deleteFileConfirm(h: Hub, id: string, f: KapFile, leave: boolean) {
  h.ui.confirm(`Delete ${f.name}?`, 'KAP removes the file from this collection and erases its versions, stored objects and vector data. The source object in the connector is not touched, and a later synchronization may add the file again.', [], 'Delete', async () => {
    const e = await h.live!.deleteFile(id);
    if (!e && leave) h.ui.go('unstructured');
    return e;
  });
}

function filesSection(h: Hub, k: KapCollection, title: string): Section {
  const lv = h.live!;
  const C = lv.cache;
  const kind = kindOf(k, C.pipelines);
  const pg = lv.filesAt(k.name);
  const ids = C.filePages[k.id]?.[pageKey(pg.offset, pg.size)];
  const total = C.fileTotal[k.id] ?? 0;
  const files = (ids ?? []).map((i) => C.files[i]).filter((f): f is KapFile => !!f);
  const pages = Math.max(1, Math.ceil(total / pg.size));
  const n = Math.floor(pg.offset / pg.size) + 1;
  return {
    title,
    note: 'Files come from the collection\'s connectors when KAP synchronizes them; they are not added here.',
    empty: ids ? 'No files in this collection.' : 'Loading files from KAP…',
    cols: ['File', 'Type', 'Size', 'Processing', 'Version', 'Changed'],
    mode: 'inline',
    rows: files.map((f) => fileRow(h, f, kind)),
    pager: {
      l: total ? `${fmt(pg.offset + 1)}–${fmt(Math.min(pg.offset + pg.size, total))} of ${fmt(total)}` : '0 files',
      size: pg.size,
      setSize: (size) => lv.setFilesAt(k.name, { offset: 0, size }),
      pg: `Page ${n} of ${pages}`,
      prev: () => n > 1 && lv.setFilesAt(k.name, { offset: pg.offset - pg.size, size: pg.size }),
      next: () => n < pages && lv.setFilesAt(k.name, { offset: pg.offset + pg.size, size: pg.size }),
      prevOff: n <= 1,
      nextOff: n >= pages,
    },
  };
}

// ================================================================== COLLECTION
export function liveCollectionScreen(h: Hub, id: string, tab0: string | undefined): ScreenModel {
  const x = derive(h);
  const { D, acc, ui } = h;
  const lv = h.live!;
  const C = lv.cache;
  const c = D.collections.find((y) => y.id === id);
  const k = kapColl(lv, id);
  if (!C.loaded) return loading(id);
  if (!c || !k || !acc.canRead(c.id)) return denied(h, 'collection', id);
  const kind = kindOf(k, C.pipelines);
  const pipe = C.pipelines?.find((p) => p.name === k.pipeline_ref) ?? null;
  const tab = COLLECTION_TABS.some(([q]) => q === tab0) ? tab0! : 'overview';
  const base = `collections/${enc(c.id)}`;
  const ags = x.agentsOf(c.id);
  const del = () =>
    ui.confirm(`Delete collection ${c.id}?`, 'KAP soft-deletes the collection: its data and role assignments are kept, and creating a collection with the same name reactivates it. Agents that use it can no longer search or query it.', ags.map((a) => ({ a, b: 'Agent', c: 'Uses this collection' })), 'Delete', async () => {
      const e = await lv.deleteCollection(c.id);
      if (!e) ui.go('collections');
      return e;
    });
  const head: PageHead = {
    title: c.id,
    icon: kind === 'indicators' ? BarChart3 : FileText,
    tabs: tabsOf(COLLECTION_TABS),
    tab,
    setTab: (v) => ui.go(v === 'overview' ? base : `${base}/${v}`),
    status: collectionStatus(lv, k),
    acts: [act('Create agent', () => ui.go(`agents?create=1&collection=${enc(c.id)}`)), ...(acc.canData ? [act('Edit settings', () => collectionForm(h, k)), act('Delete', del, 'ghost')] : [])],
    add: acc.canData
      ? act('Process files now', () =>
          ui.confirm(
            `Process ${c.id} now?`,
            'Files that are new or changed since the last run are processed now; unchanged files are skipped. A file uploaded to the bucket a moment ago is found on the data source’s next scan (within a few minutes), which processes it on its own.',
            [],
            'Process now',
            () => lv.runCollection(c.id, (run) => ui.go(`runs/${enc(run)}`)),
          ),
        )
      : undefined,
  };
  const o = C.obsTotal[k.id];
  const n = countsOf(lv, k);
  const ind = kind === 'indicators';
  let sections: Section[] = [];
  const statsOf = (): Section => ({
    stats: [
      { k: ind ? 'Observations' : 'Files', v: num(n.total), c: 'var(--brand)', icon: ind ? BarChart3 : FileText },
      ...(ind
        ? [{ k: 'Need review', v: num(n.attention), c: n.attention ? 'var(--warning)' : 'var(--neutral-500)', icon: AlertTriangle }]
        : [
            { k: 'Processing', v: num(n.busy), c: n.busy ? 'var(--info)' : 'var(--neutral-500)', icon: Loader },
            { k: 'Failed', v: num(n.attention), c: n.attention ? 'var(--danger)' : 'var(--neutral-500)', icon: XCircle },
          ]),
      { k: 'Agents', v: String(ags.length), c: 'var(--success)', icon: Bot },
    ],
  });
  const dsId = c.ds[0];

  if (tab === 'overview')
    sections = [
      statsOf(),
      {
        custom: React.createElement(
          Split,
          null,
          React.createElement(FactsPanel, {
            title: 'Setup',
            head: acc.canData ? [{ l: 'Edit settings', f: () => collectionForm(h, k) }] : undefined,
            facts: [
              { icon: ind ? BarChart3 : FileText, tone: ind ? 'var(--success)' : 'var(--info)', label: 'Content', value: ind ? 'Indicator observations' : 'Documents', sub: ind && dsId ? `Dataset ${dsId}` : undefined },
              { icon: Workflow, label: 'Pipeline', value: k.pipeline_ref, mono: true, sub: pipe ? `${pipe.kind === 'indicators' ? 'Indicator' : 'Document'} pipeline` : 'Details could not be read', acts: [{ l: 'Open', f: () => ui.go(`pipelines/${enc(k.pipeline_ref)}`), v: 'ghost' }] },
              { icon: Plug, tone: 'var(--info)', label: 'Data sources', value: k.connectors.join(', ') || '—', mono: true, sub: k.sync_strategy === 'overwrite' ? 'Same path from two sources: the latest is kept' : 'Same path from two sources: both are kept' },
              { icon: Shapes, tone: 'var(--warning)', label: 'Entity extraction', value: k.entity?.enabled ? `On · ${k.entity.entity_type_ref ?? '—'}` : 'Off', acts: [{ l: 'View', f: () => ui.go('entities'), v: 'ghost' }] },
              { icon: ShieldCheck, tone: 'var(--neutral-500)', label: 'Access', value: x.label(c.id) || 'No access policy', acts: [{ l: 'Manage', f: () => ui.go(`${base}/access`), v: 'ghost' }] },
              { icon: CalendarDays, tone: 'var(--neutral-500)', label: 'Created', value: day(k.created_at), sub: `Updated ${ago(k.updated_at)}` },
            ] satisfies PanelFact[],
          }),
          ind
            ? React.createElement(FactsPanel, {
                title: 'Observations',
                facts: [
                  { icon: BarChart3, tone: 'var(--success)', label: 'Loaded', value: o ? plural(o.total, 'observation', 'observations') : 'Not counted' },
                  { icon: AlertTriangle, tone: o?.review ? 'var(--warning)' : 'var(--neutral-500)', label: 'Need review', value: o ? fmt(o.review) : '—', sub: o?.review ? 'Agents get these with a data-quality warning' : undefined },
                  ...(dsId ? [{ icon: Table2, label: 'Dataset', value: dsId, mono: true, acts: [{ l: 'Open', f: () => ui.go(`structured/${enc(dsId)}`), v: 'ghost' as const }] }] : []),
                ],
              })
            : React.createElement(SearchCard, { s: searchInfo(h, k) }),
        ),
      },
    ];

  if (tab === 'scope') {
    const dss = c.ds.map((i) => D.datasets.find((y) => y.id === i)).filter((y): y is NonNullable<typeof y> => !!y);
    sections =
      kind === 'indicators'
        ? [
            {
              title: 'Datasets',
              note: 'An indicator metrics collection holds one dataset: the observations its pipeline loads.',
              cols: ['Dataset', 'Type', 'Records', 'Membership', 'Status'],
              rows: dss.map((d) => openRow(`sd:${d.id}`, [cell(d.id, { m: true, sub: d.desc }), cell(d.kind), cell(fmt(d.rows)), cell('Whole collection'), cell('', { p: dsPill(d) })], () => ui.go(`structured/${enc(d.id)}`))),
            },
            filesSection(h, k, 'Package files'),
          ]
        : [statsOf(), filesSection(h, k, 'Documents')];
  }

  if (tab === 'retrieval')
    sections = [
      {
        custom: ind
          ? React.createElement(FactsPanel, {
              title: 'How agents read it',
              facts: [
                { icon: BarChart3, tone: 'var(--success)', label: 'Structured query', value: 'Exact values by indicator and period', sub: 'Through the agent’s indicator tools. A value that needs review comes with a data-quality warning.' },
                { icon: Table2, label: 'Datasets queried', value: c.ds.join(', ') || '—', mono: true },
                { icon: Search, tone: 'var(--neutral-500)', label: 'Document search', value: 'Not available', sub: 'This collection holds observations, not documents.' },
              ],
            })
          : React.createElement(SearchCard, { s: searchInfo(h, k), title: 'Document search' }),
      },
    ];

  if (tab === 'access')
    sections = [
      ...accessSections(h, `collection:${c.id}`).map((s, i) => (i === 0 ? { ...s, note: SESSION_ACCESS } : s)),
      {
        custom: React.createElement(LinkList, {
          title: 'Assigned agents',
          icon: Bot,
          empty: 'No agent uses this collection. Add it to an agent’s knowledge on the agent page.',
          items: ags.map((a) => {
            const other = (lv.agColl[a] ?? []).filter((q) => q !== c.id);
            return {
              key: a,
              name: a,
              sub: `${ind ? 'Structured query' : 'Document search'}${other.length ? ` · also uses ${other.join(', ')}` : ''}`,
              open: () => ui.go(`agents/${enc(a)}`),
            };
          }),
        }),
      },
    ];
  return { head, sections };
}

// ================================================================== DATASETS (live)
/** Structured Data on a live tenant: each dataset as a card with its records and what needs review. */
export function liveDatasetsScreen(h: Hub): ScreenModel {
  const x = derive(h);
  const { D, acc, ui } = h;
  const lv = h.live!;
  const list = D.datasets.filter((d) => x.visDs(d.id)).map((d) => {
    const k = collectionOfDataset(lv.cache, d.id);
    return { d, k, o: k ? lv.cache.obsTotal[k.id] : undefined };
  });
  const review = list.reduce((a, y) => a + (y.o?.review ?? 0), 0);
  return {
    head: {
      title: 'Structured Data',
      icon: Table2,
      acts: acc.canData ? [act('Open Ingestion Pipelines', () => ui.go('pipelines'))] : [],
      stats: list.length
        ? [
            { k: 'Datasets', v: fmt(list.length), c: 'var(--brand)', icon: Table2 },
            { k: 'Records', v: fmt(list.reduce((a, y) => a + (y.o?.total ?? y.d.rows ?? 0), 0)), c: 'var(--info)', icon: BarChart3 },
            { k: 'Need review', v: fmt(review), c: review ? 'var(--warning)' : 'var(--neutral-500)', icon: AlertTriangle },
          ]
        : undefined,
    },
    sections: [
      {
        empty: lv.cache.loaded ? 'No datasets you can open.' : 'Loading datasets…',
        cards: list.map(({ d, k, o }): CardItem => ({
          key: `ds:${d.id}`,
          title: d.id,
          sub: d.desc,
          tag: d.kind,
          icon: Table2,
          accent: o?.review ? 'var(--warning)' : 'var(--success)',
          figures: [
            { k: 'Records', v: fmt(o?.total ?? d.rows) },
            { k: 'Need review', v: o ? fmt(o.review) : '—' },
            { k: 'Fields', v: String(d.fields.length) },
          ],
          chips: x.collsOfDs(d.id),
          facts: [{ k: 'Updated', v: d.upd }, ...(k ? [{ k: 'Pipeline', v: k.pipeline_ref }] : [])],
          status: dsPill(d),
          onClick: () => ui.go(`structured/${enc(d.id)}`),
        })),
      },
    ],
  };
}

// ================================================================== DATASET (indicator observations)
function correctForm(h: Hub, ds: string, o: KapObservation) {
  const per = periodLabel(o.period_type, o.period_start);
  h.ui.form(`Correct ${o.indicator.external_id} · ${per}`, [
    { type: 'kv', rows: [['Indicator', `${o.indicator.external_id} · ${o.indicator.name_en}`], ['Period', `${per} (${o.period_type})`], ['Dimension', o.dimension || '—'], ['Current value', obsValue(o)], ['Status', obsStatus(o.status)], ['Issues', o.issues.join('; ') || 'None'], ['Source', obsSource(o)]] },
    { k: 'value', label: `Value${o.indicator.unit ? ` (${o.indicator.unit})` : ''}`, type: 'text', val: o.value ?? '' },
    { k: 'status', label: 'Status', type: 'select', opts: ['valid', 'needs_review'], val: o.status, hint: 'valid: only with a value, and when every flag is a value outside the allowed range (the flags are cleared). needs_review: keeps the flags and adds a manual review reason.' },
    { k: 'reason', label: 'Reason', type: 'text', ph: 'e.g. Confirmed with the publishing agency', hint: "KAP stores no reason; it is kept in this console's audit log." },
    { type: 'note', tone: 'warn', text: 'The next load of a package overwrites this observation (same indicator, period and dimension).' },
  ], 'Save', (v) => {
    const err = checkObservation(v);
    if (err) return err;
    return h.live!.correctObservation(ds, o.id, { value: String(v.value ?? ''), status: String(v.status ?? ''), reason: String(v.reason ?? '').trim() });
  });
}

function observationsSection(h: Hub, ds: string, k: KapCollection): Section {
  const lv = h.live!;
  const pg = lv.obsAt(ds);
  const page = lv.cache.obs[k.id]?.[obsKey(pg.status, pg.offset, pg.size)];
  const total = page?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / pg.size));
  const n = Math.floor(pg.offset / pg.size) + 1;
  const set = (v: Partial<typeof pg>) => lv.setObsAt(ds, { ...pg, ...v });
  return {
    title: pg.status === 'needs_review' ? 'Observations that need review' : 'Observations',
    sacts: pg.status === 'needs_review' ? [act('Show all', () => set({ status: '', offset: 0 }))] : [act('Needs review only', () => set({ status: 'needs_review', offset: 0 }))],
    note: 'From KAP, newest period first.',
    empty: page ? (pg.status ? 'No observation needs review.' : 'No observations.') : 'Loading observations from KAP…',
    cols: ['Indicator', 'Period', 'Dimension', 'Value', 'Status', 'Issues', 'Source', 'Updated'],
    mode: 'inline',
    rows: (page?.items ?? []).map((o): Row => ({
      key: `o:${o.id}`,
      cells: [
        cell(o.indicator.external_id, { m: true, sub: o.indicator.name_en }),
        cell(periodLabel(o.period_type, o.period_start)),
        cell(o.dimension || '—'),
        cell(obsValue(o)),
        cell('', { p: o.status === 'valid' ? ['approved', 'Valid'] : ['hold', obsStatus(o.status)] }),
        cell(o.issues.join('; ') || '—'),
        cell(obsSource(o)),
        cell(ago(o.updated_at)),
      ],
      acts: h.acc.canData ? [act('Correct', () => correctForm(h, ds, o))] : [],
    })),
    pager: {
      l: total ? `${fmt(pg.offset + 1)}–${fmt(Math.min(pg.offset + pg.size, total))} of ${fmt(total)}` : '0 observations',
      size: pg.size,
      setSize: (size) => set({ size, offset: 0 }),
      pg: `Page ${n} of ${pages}`,
      prev: () => n > 1 && set({ offset: pg.offset - pg.size }),
      next: () => n < pages && set({ offset: pg.offset + pg.size }),
      prevOff: n <= 1,
      nextOff: n >= pages,
    },
  };
}

export function liveDatasetScreen(h: Hub, id: string, tab0: string | undefined): ScreenModel {
  const x = derive(h);
  const { D, ui } = h;
  const lv = h.live!;
  if (!lv.cache.loaded) return loading(id);
  const m = datasetScreen(h, id, tab0);
  const d = D.datasets.find((y) => y.id === id);
  const k = collectionOfDataset(lv.cache, id);
  if (m.denied || !d || !k) return m.denied ? m : denied(h, 'dataset', id);
  const tab = DATASET_TABS.some(([q]) => q === tab0) ? tab0! : 'overview';
  const o = lv.cache.obsTotal[k.id];
  const showReview = () => {
    lv.setObsAt(id, { ...lv.obsAt(id), status: 'needs_review', offset: 0 });
    ui.go(`structured/${enc(id)}/preview`);
  };
  const head: PageHead = { ...m.head, icon: Table2, sub: d.desc || undefined, status: dsPill(d) };
  let sections = m.sections;
  const pct = o && o.total ? Math.round((1 - o.review / o.total) * 1000) / 10 : null;
  const stats: Section = {
    stats: [
      { k: 'Records', v: o ? fmt(o.total) : '—', c: 'var(--brand)', icon: BarChart3 },
      { k: 'Need review', v: o ? fmt(o.review) : '—', c: o?.review ? 'var(--warning)' : 'var(--neutral-500)', icon: AlertTriangle },
      { k: 'Valid', v: pct == null ? '—' : `${pct}%`, c: 'var(--success)', icon: CheckCircle2 },
      { k: 'Fields', v: String(d.fields.length), c: 'var(--info)', icon: Columns3 },
    ],
  };

  if (tab === 'overview')
    sections = [
      stats,
      {
        custom: React.createElement(
          Split,
          null,
          React.createElement(FactsPanel, {
            title: 'Setup',
            facts: [
              { icon: Table2, tone: 'var(--success)', label: 'Type', value: d.kind, sub: 'Loaded by an indicator pipeline' },
              { icon: Database, label: 'Collection', value: k.name, mono: true, acts: [{ l: 'Open', f: () => ui.go(`collections/${enc(k.name)}`), v: 'ghost' }] },
              { icon: Workflow, label: 'Pipeline', value: k.pipeline_ref, mono: true, sub: `Data sources: ${k.connectors.join(', ') || '—'}`, acts: [{ l: 'Open', f: () => ui.go(`pipelines/${enc(k.pipeline_ref)}`), v: 'ghost' }] },
              { icon: Columns3, tone: 'var(--info)', label: 'Fields', value: `${d.fields.length} fields`, sub: 'Keys: indicator, period, dimension', acts: [{ l: 'Schema', f: () => ui.go(`structured/${enc(id)}/schema`), v: 'ghost' }] },
              { icon: ShieldCheck, tone: 'var(--neutral-500)', label: 'Access policies', value: x.polN(`dataset:${d.id}`) || 'None' },
            ] satisfies PanelFact[],
          }),
          React.createElement(FactsPanel, {
            title: 'Data quality',
            facts: [
              {
                icon: o?.review ? AlertTriangle : CheckCircle2,
                tone: o?.review ? 'var(--warning)' : 'var(--success)',
                label: 'Need review',
                value: o ? (o.review ? `${fmt(o.review)} of ${fmt(o.total)} observations` : 'None') : '—',
                sub: o?.review ? 'Flagged by the package validation or a reviewer. Agents get them with a warning.' : undefined,
                acts: o?.review ? [{ l: 'Review', f: showReview, v: 'primary' }] : undefined,
              },
              { icon: CalendarDays, tone: 'var(--info)', label: 'Last update', value: d.upd },
              { icon: Eye, label: 'Preview', value: 'Browse the observations', acts: [{ l: 'Open', f: () => ui.go(`structured/${enc(id)}/preview`), v: 'ghost' }] },
            ] satisfies PanelFact[],
          }),
        ),
      },
    ];
  if (tab === 'preview') sections = [observationsSection(h, id, k)];
  if (tab === 'quality')
    sections = [
      {
        custom: React.createElement(ChecksList, {
          icons: { ok: CheckCircle2, warn: AlertTriangle, na: CircleDashed },
          items: [
            {
              label: 'Observations flagged for review',
              state: !o ? 'na' : o.review ? 'warn' : 'ok',
              value: !o ? 'Not counted' : o.review ? `${fmt(o.review)} to review` : 'None',
              detail: o ? `${fmt(o.review)} of ${fmt(o.total)} observations` : undefined,
              act: o?.review ? { l: 'Review', f: showReview, v: 'primary' } : undefined,
            },
            { label: 'Duplicate keys', state: 'ok', value: 'Prevented', detail: 'KAP keeps one observation per indicator, period and dimension.' },
            { label: 'Required fields and value ranges', state: 'na', value: 'In the pipeline', detail: 'Failures show as issues on the observation.' },
            { label: 'Freshness', state: 'na', value: d.upd, detail: 'Last package or collection change.' },
          ] satisfies CheckItem[],
        }),
      },
    ];
  if (tab === 'prov')
    sections = [
      ...m.sections.filter((s) => s.form),
      { ...filesSection(h, k, 'Source files and versions'), note: 'Package files of the collection. KAP does not report rows per file.' },
    ];
  if (tab === 'usage')
    sections = [
      ...m.sections.filter((s) => s.title !== 'Collections' && s.title !== 'Extracted entities').map((s, i) => (i === 0 ? { ...s, note: SESSION_ACCESS } : s)),
      {
        custom: React.createElement(LinkList, {
          title: 'Used through',
          icon: Database,
          tone: 'var(--success)',
          empty: 'Not in any collection.',
          items: x.collsOfDs(d.id).filter(h.acc.canRead).map((cid) => ({
            key: cid,
            name: cid,
            sub: x.agentsOf(cid).length ? `Agents: ${x.agentsOf(cid).join(', ')}` : 'No agent uses it',
            open: () => ui.go(`collections/${enc(cid)}`),
          })),
        }),
      },
    ];
  return { head, sections };
}

// ================================================================== DOCUMENTS
export function liveDocumentsScreen(h: Hub, F: UdFilters, setF: (f: UdFilters) => void): ScreenModel {
  const m = documentsScreen(h, F, setF);
  const tr = h.live!.cache.truncated;
  const all = documentResults(h, F).all;
  const by = (s: string[]) => all.filter((d) => s.includes(d.pst)).length;
  const failed = by(['Failed']);
  const busy = by(['Processing', 'Pending']);
  return {
    ...m,
    head: {
      ...m.head,
      icon: FileText,
      acts: h.acc.canData ? [act('Open Ingestion Pipelines', () => h.ui.go('pipelines'))] : [],
      stats: all.length
        ? [
            { k: 'Documents', v: fmt(all.length), c: 'var(--brand)', icon: FileText, sub: tr.length ? `Newest ${fmt(MAX_DOCS)} of ${tr.join(', ')}` : undefined },
            { k: 'Ready', v: fmt(by(['Completed'])), c: 'var(--success)', icon: CheckCircle2 },
            { k: 'Processing', v: fmt(busy), c: busy ? 'var(--info)' : 'var(--neutral-500)', icon: Loader },
            { k: 'Failed', v: fmt(failed), c: failed ? 'var(--danger)' : 'var(--neutral-500)', icon: XCircle },
          ]
        : undefined,
    },
    sections: m.sections.map((s, i) =>
      i === 0
        ? {
            ...s,
            sacts: [],
            empty: h.live!.cache.loaded ? s.empty : 'Loading documents from KAP…',
          }
        : s,
    ),
  };
}

export function liveDocumentScreen(h: Hub, id: string, tab0: string | undefined, results: string[] | null): ScreenModel {
  const { ui, acc } = h;
  const lv = h.live!;
  const C = lv.cache;
  const f = docIds(C).get(id);
  if (!C.loaded || !f) return loading(id);
  const m = documentScreen(h, id, tab0, results);
  if (m.denied) return m;
  const d = h.D.documents.find((y) => y.id === id)!;
  const k = C.collections.find((c) => c.id === f.collection_id)!;
  const pipe = C.pipelines?.find((p) => p.name === k.pipeline_ref) ?? null;
  const tab = DOCUMENT_TABS.some(([q]) => q === tab0) ? tab0! : 'overview';
  const vers = C.versions[f.id]?.slice().sort((a, b) => b.version_number - a.version_number);
  const download = act('Download', () => lv.download(id));
  const head: PageHead = {
    ...m.head,
    icon: FileText,
    sub: f.source_path || undefined,
    // KAP exposes neither the extracted text nor entities per file: no tabs that could only say so
    tabs: m.head.tabs?.filter((t) => t.value !== 'content' && t.value !== 'ents'),
    status: pstPill(d.pst, d.pst),
    acts: [...(m.head.acts ?? []), download, ...(acc.canData ? [act('Reprocess', () => reprocessConfirm(h, id, f)), act('Delete', () => deleteFileConfirm(h, id, f, true), 'ghost')] : [])],
  };
  let sections = m.sections;

  const lastProcessed = f.current_version?.processed_at ?? vers?.find((v) => v.is_current)?.processed_at ?? null;
  const procPanel = () =>
    React.createElement(FactsPanel, {
      title: 'Processing',
      head: acc.canData ? [{ l: 'Reprocess', f: () => reprocessConfirm(h, id, f) }] : undefined,
      facts: [
        {
          icon: d.pst === 'Failed' ? XCircle : d.pst === 'Completed' ? CheckCircle2 : Loader,
          tone: d.pst === 'Failed' ? 'var(--danger)' : d.pst === 'Completed' ? 'var(--success)' : 'var(--info)',
          label: 'Status',
          value: d.pst,
          sub: d.err || `KAP state: ${stateLabel(f.state)}${f.processing_started_at && d.pst !== 'Completed' ? ` · started ${ago(f.processing_started_at)}` : ''}`,
        },
        { icon: CalendarDays, tone: 'var(--neutral-500)', label: 'Last processed', value: lastProcessed ? day(lastProcessed) : '—', sub: 'Current version' },
        { icon: Workflow, label: 'Pipeline', value: k.pipeline_ref, mono: true, acts: [{ l: 'Open', f: () => ui.go(`pipelines/${enc(k.pipeline_ref)}/config`), v: 'ghost' }] },
        { icon: Search, tone: 'var(--info)', label: 'Embedding model', value: pipe?.embedding_model_ref || '—', mono: true },
        { icon: Shapes, tone: 'var(--warning)', label: 'Entity extraction', value: k.entity?.enabled ? `On · ${k.entity.entity_type_ref ?? '—'}` : 'Off', sub: "The collection's setting" },
      ] satisfies PanelFact[],
    });

  if (tab === 'overview')
    sections = [
      {
        custom: React.createElement(
          Split,
          null,
          React.createElement(FactsPanel, {
            title: 'File',
            facts: [
              { icon: FileText, tone: 'var(--info)', label: 'Type and size', value: `${d.ty} · ${bytes(f.size_bytes)}` },
              { icon: Database, tone: 'var(--success)', label: 'Collection', value: k.name, mono: true, sub: `Data source ${d.src.conn || f.connector_id}`, acts: [{ l: 'Open', f: () => ui.go(`collections/${enc(k.name)}`), v: 'ghost' }] },
              { icon: History, label: 'Latest version', value: d.vers[0][0], sub: d.vers[0][1] + (d.vers[0][2] ? ` · ${d.vers[0][2]}` : ''), acts: [{ l: 'All versions', f: () => ui.go(`unstructured/${enc(id)}/versions`), v: 'ghost' }] },
              { icon: CalendarDays, tone: 'var(--neutral-500)', label: 'Content changed', value: day(f.content_changed_at), sub: `Added ${day(f.created_at)}` },
            ] satisfies PanelFact[],
          }),
          procPanel(),
        ),
      },
    ];
  if (tab === 'versions')
    sections = [
      {
        empty: vers ? 'No versions stored yet.' : 'Loading versions from KAP…',
        cols: ['Version', 'Created', 'Size', 'Content hash', 'Processed', 'Current'],
        rows: (vers ?? []).map((v) => ({
          key: `v:${v.id}`,
          cells: [cell(`v${v.version_number}`, { m: true }), cell(day(v.created_at), { sub: v.mtime ? `Source modified ${day(v.mtime)}` : '' }), cell(bytes(v.size_bytes)), cell(v.content_sha256.slice(0, 12), { m: true, tip: v.content_sha256 }), cell(v.processed_at ? day(v.processed_at) : 'Not processed'), cell(v.is_current ? 'Current' : '—')],
        })),
      },
    ];
  if (tab === 'proc') sections = [{ custom: procPanel() }];
  if (tab === 'content') sections = [{ form: true, rows: [fr('Extracted content', 'Not available from KAP', 'KAP serves the original file; extracted text and chunks are not exposed.', [download])] }];
  if (tab === 'ents')
    sections = [{ form: true, rows: [fr('Entity extraction', k.entity?.enabled ? `On · ${k.entity.entity_type_ref ?? '—'}` : 'Off', "The collection's setting"), fr('Extracted entities', '—', 'KAP has no API for the entities extracted from a file')] }];
  if (tab === 'usage') sections = m.sections.map((s) => (s.title === 'Collections' ? { ...s, sacts: [], note: 'A file belongs to the collection whose data sources deliver it.' } : s));
  return { head, sections };
}

// ================================================================== BUSINESS ENTITIES
const DT_LIVE = ['Text', 'Number', 'Date', 'Boolean', 'Category'];

export function liveEntitiesScreen(h: Hub, v: EntitiesView): ScreenModel {
  const { D, acc, ui } = h;
  const lv = h.live!;
  const C = lv.cache;
  const tab = ENTITY_TABS.some(([q]) => q === v.tab) ? v.tab! : 'types';
  const m = entitiesScreen(h, v);
  const head: PageHead = { ...m.head, add: undefined };
  const canData = acc.canData;
  const RL = D.onto.rels;
  let sections = m.sections;

  if (tab === 'types') {
    const createF = () =>
      ui.form('Create entity type', [
        { k: 'n', label: 'Name', type: 'text', ph: 'e.g. Supplier', hint: '4–64 letters, digits and underscores.' },
        { k: 'd', label: 'Description', type: 'text' },
        { k: 'idn', label: 'First attribute', type: 'text', ph: 'e.g. supplier_id', hint: 'Required on every entity. Add more attributes afterwards.' },
        { k: 'idt', label: 'Data type', type: 'select', opts: DT_LIVE, val: 'Text' },
      ], 'Create', (f) => {
        const n = String(f.n ?? '').trim();
        const err = checkEntityTypeName(n, C.entityTypes.map((e) => e.name));
        if (err) return err;
        if (!String(f.idn ?? '').trim()) return 'Enter the first attribute.';
        return lv.createEntityType(f);
      });
    const editF = (name: string, d0: string) =>
      ui.form(`Edit entity type · ${name}`, [
        { k: 'n', label: 'Name', type: 'text', val: name, ro: true },
        { k: 'd', label: 'Description', type: 'text', val: d0 },
        { type: 'note', tone: 'info', text: 'Changing the description re-ingests every collection that extracts this type. KAP has no extraction guidance.' },
      ], 'Save', (f) => {
        const d = String(f.d ?? '').trim();
        if (d === d0) return 'No change.';
        return lv.updateEntityType(name, { description: d }, 'description');
      });
    const attrF = (name: string) => {
      const e = C.entityTypes.find((y) => y.name === name)!;
      ui.form(`Add attribute · ${name}`, [
        { k: 'n', label: 'Attribute', type: 'text', val: '' },
        { k: 'ty', label: 'Data type', type: 'select', opts: DT_LIVE, val: 'Text' },
        { k: 'req', label: 'Required', type: 'select', opts: ['No', 'Yes'], val: 'No' },
        { k: 'hint', label: 'Description (optional)', type: 'text', val: '' },
        { type: 'note', tone: 'warn', text: 'Changing the schema re-ingests every collection that extracts this type.' },
      ], 'Add', (f) => {
        const n = String(f.n ?? '').trim();
        if (!n) return 'Enter the attribute name.';
        if (Object.keys(e.schema?.properties ?? {}).some((a) => a.toLowerCase() === n.toLowerCase())) return 'This attribute exists.';
        return lv.updateEntityType(name, { schema: schemaWithAttr(e.schema, { n, ty: String(f.ty), req: f.req === 'Yes', hint: String(f.hint ?? '').trim() }) }, `added attribute ${n}`);
      });
    };
    const rmAttr = (name: string, a: string) => {
      const e = C.entityTypes.find((y) => y.name === name)!;
      ui.confirm(`Remove attribute ${a} from ${name}?`, 'KAP replaces the schema; every collection that extracts this type is re-ingested.', [], 'Remove', () => lv.updateEntityType(name, { schema: schemaWithoutAttr(e.schema, a) }, `removed attribute ${a}`));
    };
    const del = (name: string) => {
      const used = collectionsUsingType(C, name);
      if (used.length) return ui.form(`Delete entity type ${name}?`, [{ type: 'note', tone: 'warn', text: 'KAP keeps an entity type while a collection refers to it. Change these collections first:' }, { type: 'kv', rows: used.map((c) => [c, 'Collection · entity extraction']) }], 'Close', () => '');
      ui.confirm(`Delete entity type ${name}?`, 'KAP deactivates the entity type; it is no longer served by the API.', [], 'Delete', () => lv.deleteEntityType(name));
    };
    head.add = canData ? act('Create entity type', createF, 'primary') : undefined;
    sections = [
      {
        custom: React.createElement(EntityTypeCards, {
          empty: C.loaded ? 'No entity types yet. Create one to group documents into business entities.' : 'Loading entity types…',
          items: C.entityTypes.map((e): EntityTypeItem => {
            const attrs = D.onto.types.find((y) => y.n === e.name)?.attrs ?? [];
            return {
              name: e.name,
              description: e.description,
              updated: ago(e.updated_at),
              attrs: attrs.map((a) => ({ n: a.n, ty: a.ty, req: !!a.req, hint: a.hint, remove: canData ? () => rmAttr(e.name, a.n) : undefined })),
              collections: collectionsUsingType(C, e.name).map((n) => ({ n, open: () => ui.go(`collections/${enc(n)}`) })),
              rels: RL.filter((r) => r.src === e.name || r.tgt === e.name).length,
              addAttr: canData ? () => attrF(e.name) : undefined,
              edit: canData ? () => editF(e.name, e.description) : undefined,
              del: canData ? () => del(e.name) : undefined,
            };
          }),
        }),
      },
    ];
  }
  if (tab === 'rels') {
    head.add = m.head.add;
    sections = m.sections.map((s, i) => (i === 0 ? { ...s, note: 'Kept in this console only (session): KAP has no relationship types.' } : s));
  }
  if (tab === 'map') sections = m.sections;
  if (tab === 'inst') {
    const on = C.collections.filter((c) => c.entity?.enabled);
    sections = [
      { callout: 'KAP does not list the entities it extracts. These collections group their files into entities of a type.' },
      {
        custom: React.createElement(LinkList, {
          title: 'Collections with entity extraction',
          icon: Database,
          tone: 'var(--success)',
          empty: 'No collection extracts entities. Turn it on in a collection’s settings.',
          items: on.map((c) => ({
            key: c.name,
            name: c.name,
            sub: `Entity type ${c.entity.entity_type_ref ?? '—'}`,
            side: C.fileTotal[c.id] != null ? `${fmt(C.fileTotal[c.id])} files` : undefined,
            open: () => ui.go(`collections/${enc(c.name)}`),
          })),
        }),
      },
    ];
  }
  if (tab === 'agents') {
    const typeOf = (n: string) => {
      const c = C.collections.find((y) => y.name === n);
      return c?.entity?.enabled ? (c.entity.entity_type_ref ?? null) : null;
    };
    const rows = Object.entries(lv.agColl)
      .map(([a, cs]) => ({ a, cs: cs.filter((n) => typeOf(n)) }))
      .filter((r) => r.cs.length)
      .sort((p, q) => p.a.localeCompare(q.a));
    sections = [
      {
        custom: React.createElement(LinkList, {
          title: 'Agents that use entity extraction',
          icon: Bot,
          empty: 'No agent uses a collection with entity extraction.',
          items: rows.map(({ a, cs }) => ({
            key: a,
            name: a,
            sub: `Collections ${cs.join(', ')}`,
            side: [...new Set(cs.map((n) => typeOf(n)!))].join(', '),
            open: () => ui.go(`agents/${enc(a)}`),
          })),
        }),
      },
    ];
  }
  // at a glance, on every tab
  const attrN = C.entityTypes.reduce((n, e) => n + Object.keys(e.schema?.properties ?? {}).length, 0);
  const extracting = C.collections.filter((c) => c.entity?.enabled).length;
  const agentsN = Object.values(lv.agColl).filter((cs) => cs.some((n) => C.collections.find((y) => y.name === n)?.entity?.enabled)).length;
  head.icon = Shapes;
  head.stats = [
    { k: 'Entity types', v: fmt(C.entityTypes.length), c: 'var(--warning)', icon: Shapes },
    { k: 'Attributes', v: fmt(attrN), c: 'var(--info)', icon: ListTree },
    { k: 'Collections extracting', v: fmt(extracting), c: 'var(--success)', icon: Database },
    { k: 'Agents using them', v: fmt(agentsN), c: 'var(--brand)', icon: Bot },
  ];
  return { head, sections };
}
