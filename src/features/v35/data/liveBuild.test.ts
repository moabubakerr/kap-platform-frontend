import * as React from 'react';
import { describe, expect, it } from 'vitest';
import type { CheckItem, LinkItem, PanelFact } from '@/components/common/panels';
import type { SearchInfo } from './CollectionParts';
import type { EntityTypeItem } from './EntityParts';
import { can, iamStore } from '@/v35/iam';
import { initialBusinessData, type BusinessData } from '@/v35/data/businessData';
import type { FormField, FormValues, SaveResult } from '@/engine/dialogs';
import type { ScreenModel } from '@/engine/types';
import { datasetsScreen, type DataUi, type Hub, type LiveHub } from './build';
import { agentCollections, obsKey, pageKey, toIngestRef, toTenantData, type KapCache } from './fromKap';
import { fixtureCache } from './fromKap.fixtures';
import { liveCollectionScreen, liveCollectionsScreen, liveDatasetScreen, liveDatasetsScreen, liveDocumentScreen, liveDocumentsScreen, liveEntitiesScreen } from './liveBuild';
import { UD_DEFAULT } from './session';
import { AUTO_TYPE } from './liveBuild';
import { SUMMARY_PROMPT } from './search';

type Calls = { forms: { title: string; fields: FormField[]; save: (v: FormValues) => SaveResult }[]; confirms: { title: string; fn: () => unknown }[]; go: string[]; writes: [string, ...unknown[]][] };

function liveHub(uid = 'r.haddad', cache: KapCache = fixtureCache()): Hub & { calls: Calls } {
  const calls: Calls = { forms: [], confirms: [], go: [], writes: [] };
  const data: BusinessData = initialBusinessData();
  data.tenants.sandbox = toTenantData(cache, data.tenants.sandbox);
  const iam = structuredClone(iamStore.get());
  const pages: Record<string, { offset: number; size: number; status?: string }> = {};
  const w = (name: string) => (...a: unknown[]) => { calls.writes.push([name, ...a]); return Promise.resolve(''); };
  const live: LiveHub = {
    cache,
    agColl: agentCollections(cache.agents),
    filesAt: (c) => (pages[`f:${c}`] as { offset: number; size: number }) ?? { offset: 0, size: 25 },
    setFilesAt: (c, v) => { pages[`f:${c}`] = v; },
    obsAt: (d) => (pages[`o:${d}`] as { offset: number; size: number; status: string }) ?? { offset: 0, size: 25, status: '' },
    setObsAt: (d, v) => { pages[`o:${d}`] = v; },
    createCollection: w('createCollection'), updateCollection: w('updateCollection'), deleteCollection: w('deleteCollection'), fixSearch: w('fixSearch'), runCollection: w('runCollection'),
    reprocessFile: w('reprocessFile'), deleteFile: w('deleteFile'), download: (id) => { calls.writes.push(['download', id]); },
    correctObservation: w('correctObservation'), createEntityType: w('createEntityType'), updateEntityType: w('updateEntityType'), deleteEntityType: w('deleteEntityType'),
  };
  const ui: DataUi = {
    go: (p) => calls.go.push(p),
    form: (title, fields, _s, save) => calls.forms.push({ title, fields, save }),
    confirm: (title, _b, _i, _c, fn) => calls.confirms.push({ title, fn }),
    toast: () => {},
    setD: (fn) => fn(data.tenants.sandbox, data),
    setIam: (fn) => fn(iam),
    later: (fn) => fn(),
  };
  return {
    t: 'sandbox', all: data, D: data.tenants.sandbox, iam, ing: toIngestRef(cache), ui, effU: uid, setEffU: () => {}, live, calls,
    acc: {
      uid,
      canData: can(uid, 'sandbox', 'data:manage', 'collection', '*'),
      canGrant: can(uid, 'sandbox', 'grant:manage', 'tenant', '*'),
      // the sample IAM grants name sample collections; read everything here
      canRead: () => true,
      canAgent: (p, a) => can(uid, 'sandbox', p, 'agent', a),
    },
  };
}

const table = (m: ScreenModel, i = 0) => m.sections.filter((s) => s.cols)[i];
const lv0 = (h: Hub) => h.live!;
/** the props of the two panels of a collection overview (setup, then search or observations) */
const panels = (m: ScreenModel) => {
  const split = m.sections.find((s) => s.custom)!.custom as React.ReactElement<{ children: React.ReactNode }>;
  return (React.Children.toArray(split.props.children) as React.ReactElement<Record<string, unknown>>[]).map((e) => e.props);
};
const formVal = (m: ScreenModel, label: string) => m.sections.flatMap((s) => (s.form ? s.rows ?? [] : [])).find((r) => r.cells[0].v === label)?.cells[1];

describe('live Business Data Hub screens', () => {
  it('lists KAP collections with real counts and agents', () => {
    const h = liveHub();
    expect(h.acc.canData).toBe(true);
    const m = liveCollectionsScreen(h);
    const cards = m.sections[0].cards!;
    expect(cards.map((r) => r.title)).toEqual(['sandbox_indicators', 'sandbox_docs']);
    expect(cards.map((r) => `${r.figures![0].v} ${r.figures![0].k}`)).toEqual(['520 Observations', '3 Files']);
    expect(cards.map((r) => r.status)).toEqual([['hold', '3 to review'], ['hold', '1 failed']]);
    expect(cards.map((r) => r.chips)).toEqual([['sandbox_indicators_agent', 'sbx_research_agent'], ['sbx_research_agent']]);
    expect(m.head.stats!.map((s) => s.v)).toEqual(['2', '3', '520', '4']);
  });

  it('creates a collection in KAP through the form', async () => {
    const h = liveHub();
    liveCollectionsScreen(h).head.add!.f();
    const f = h.calls.forms[0];
    expect(f.fields.map((x) => ('k' in x ? x.k : x.type))).toEqual(['name', 'connectors', 'pipeline', 'sync', 'search', 'entityType', 'depth', 'root', 'model', 'prompt', 'note']);
    // search is on by default, with the shared summary prompt; the fixture pipeline has no summary step (warned)
    const val = (k: string) => (f.fields.find((x) => 'k' in x && x.k === k) as { val?: string }).val;
    expect([val('search'), val('entityType'), val('depth'), val('root'), val('model'), val('prompt')]).toEqual(['Yes', AUTO_TYPE, '1', '/', 'chat_default', SUMMARY_PROMPT]);
    expect(f.fields.some((x) => x.type === 'note' && /docs_pipeline/.test(x.text))).toBe(true);
    const v0 = Object.fromEntries(f.fields.filter((x): x is FormField & { k: string } => 'k' in x).map((x) => [x.k, (x as { val?: unknown }).val]));
    expect(await f.save({ ...v0, name: 'ab', pipeline: 'docs_pipeline', connectors: ['sbx_bucket'] })).toMatch(/4–32/);
    expect(await f.save({ ...v0, name: 'supplier_docs', pipeline: 'docs_pipeline', connectors: ['sbx_bucket'], depth: '0' })).toMatch(/Folder depth/);
    expect(await f.save({ ...v0, name: 'supplier_docs', pipeline: 'docs_pipeline', connectors: ['sbx_bucket'], sync: 'unique_name' })).toBe('');
    expect(h.calls.writes[0]).toEqual(['createCollection', { name: 'supplier_docs', pipeline: 'docs_pipeline', connectors: ['sbx_bucket'], sync: 'unique_name', search: { on: true, typeRef: '', root: '/', depth: 1, model: 'chat_default', prompt: SUMMARY_PROMPT } }]);
    // an indicator collection gets no entity block
    expect(await f.save({ ...v0, name: 'more_ind', pipeline: 'indicator_pipeline', connectors: ['sbx_bucket'], sync: 'unique_name' })).toBe('');
    expect(h.calls.writes[1]).toEqual(['createCollection', { name: 'more_ind', pipeline: 'indicator_pipeline', connectors: ['sbx_bucket'], sync: 'unique_name', entity: 'Off' }]);
  });

  it('shows whether a document collection is searchable by agents and fixes it', async () => {
    const h = liveHub();
    h.live!.cache.groupPaths = { 'c-sandbox_docs': { paths: ['samples/a.pdf', 'samples/b.pdf', 'reports/2026/q1.pdf', 'root.pdf'], total: 4 } };
    const m = liveCollectionScreen(h, 'sandbox_docs', 'overview');
    const s = panels(m)[1].s as SearchInfo;
    expect(s.ok).toBe(false);
    expect(s.missing.join('; ')).toMatch(/no group id template/);
    expect(s.missing.join('; ')).toMatch(/no summary step/);
    expect(s.groups).toEqual(['c-sandbox_docs:reports', 'c-sandbox_docs:samples']);
    expect(s.groupsNote).toMatch(/1 file directly in the root/);
    s.fix!.f();
    expect(h.calls.confirms[0].title).toBe('Make sandbox_docs searchable by agents?');
    await h.calls.confirms[0].fn();
    expect(h.calls.writes[h.calls.writes.length - 1]).toEqual(['fixSearch', 'sandbox_docs']);
  });

  it('shows a collection with KAP settings, paged files and read-only agents', async () => {
    const h = liveHub();
    const ov = liveCollectionScreen(h, 'sandbox_docs', undefined);
    const fact = (l: string) => (panels(ov)[0].facts as PanelFact[]).find((f) => f.label === l);
    expect(fact('Pipeline')?.value).toBe('docs_pipeline');
    expect(fact('Entity extraction')?.value).toBe('On · Customer');
    expect(ov.sections[0].stats!.map((x) => x.k)).toEqual(['Files', 'Processing', 'Failed', 'Agents']);
    expect(ov.head.acts!.map((a) => a.l)).toEqual(['Create agent', 'Edit settings', 'Delete']);
    expect(ov.head.add!.l).toBe('Process files now');
    ov.head.add!.f();
    expect(h.calls.confirms[0].title).toBe('Process sandbox_docs now?');
    await h.calls.confirms[0].fn();
    expect(h.calls.writes[0]).toEqual(['runCollection', 'sandbox_docs', expect.any(Function)]);
    ov.head.acts!.find((a) => a.l === 'Delete')!.f();
    expect(await h.calls.confirms[1].fn()).toBe('');
    expect(h.calls.writes[1]).toEqual(['deleteCollection', 'sandbox_docs']);
    expect(h.calls.go).toContain('collections');

    // a page of files that has not loaded yet, then a loaded one
    expect(table(liveCollectionScreen(h, 'sandbox_docs', 'scope')).empty).toBe('Loading files from KAP…');
    h.live!.cache.filePages['c-sandbox_docs'] = { [pageKey(0, 25)]: ['f2', 'f1'] };
    const sc = table(liveCollectionScreen(h, 'sandbox_docs', 'scope'));
    expect(sc.rows!.map((r) => r.cells[0].v)).toEqual(['Broken.docx', 'Guide.pdf']);
    expect(sc.rows![0].cells[3].p).toEqual(['rejected', 'Failed parse']);
    expect(sc.rows![0].acts!.map((a) => a.l)).toEqual(['Open', 'Download', 'Reprocess', 'Delete']);
    expect(sc.pager!.l).toBe('1–3 of 3');
    sc.rows![0].acts![2].f();
    await h.calls.confirms[h.calls.confirms.length - 1].fn();
    expect(h.calls.writes[h.calls.writes.length - 1]).toEqual(['reprocessFile', 'sandbox_docs:Broken.docx']);

    const ac = liveCollectionScreen(h, 'sandbox_indicators', 'access');
    const ag = ac.sections.map((s) => s.custom as React.ReactElement<{ title: string; items: LinkItem[] }> | undefined).find((e) => e?.props.title === 'Assigned agents')!;
    expect(ag.props.items.map((i) => i.name)).toEqual(['sandbox_indicators_agent', 'sbx_research_agent']);
    ag.props.items[0].open!();
    expect(h.calls.go).toContain('agents/sandbox_indicators_agent');
    // KAP reports no usage: no table of empty values
    expect(ac.sections.some((s) => s.title === 'Usage')).toBe(false);
  });

  it('shows observations as a structured dataset and corrects one', async () => {
    const h = liveHub();
    expect(table(datasetsScreen(h)).rows!.map((r) => [r.cells[0].v, r.cells[2].v])).toEqual([['sandbox_indicators_observations', '520']]);
    const cards = liveDatasetsScreen(h).sections[0].cards!;
    expect(cards.map((c) => [c.title, c.figures![0].v, c.figures![1].v])).toEqual([['sandbox_indicators_observations', '520', '3']]);
    const ov = liveDatasetScreen(h, 'sandbox_indicators_observations', undefined);
    expect(ov.sections[0].stats!.find((s) => s.k === 'Need review')!.v).toBe('3');
    const quality = (panels(ov)[1].facts as PanelFact[])[0];
    expect(quality.value).toBe('3 of 520 observations');
    quality.acts![0].f();
    expect(h.calls.go).toContain('structured/sandbox_indicators_observations/preview');
    lv0(h).setObsAt('sandbox_indicators_observations', { offset: 0, size: 25, status: '' });
    const pv = table(liveDatasetScreen(h, 'sandbox_indicators_observations', 'preview'));
    expect(pv.rows!.map((r) => r.cells[4].p)).toEqual([['approved', 'Valid'], ['hold', 'Needs review']]);
    expect(pv.pager!.pg).toBe('Page 1 of 21');
    pv.rows![1].acts![0].f();
    const f = h.calls.forms[0];
    expect(await f.save({ value: 'x', status: 'valid' })).toMatch(/number/);
    expect(await f.save({ value: '4.2', status: 'valid', reason: 'Checked' })).toBe('');
    expect(h.calls.writes[0]).toEqual(['correctObservation', 'sandbox_indicators_observations', 'o2', { value: '4.2', status: 'valid', reason: 'Checked' }]);
    // the status filter is a page of its own
    pv.sacts![0].f();
    expect(h.live!.obsAt('sandbox_indicators_observations').status).toBe('needs_review');
    expect(table(liveDatasetScreen(h, 'sandbox_indicators_observations', 'preview')).empty).toBe('Loading observations from KAP…');
    h.live!.cache.obs['c-sandbox_indicators'][obsKey('needs_review', 0)] = { items: [], total: 0 };
    expect(table(liveDatasetScreen(h, 'sandbox_indicators_observations', 'preview')).empty).toBe('No observation needs review.');
    // no invented quality scores
    const q = (liveDatasetScreen(h, 'sandbox_indicators_observations', 'quality').sections[0].custom as React.ReactElement<{ items: CheckItem[] }>).props.items;
    expect(q.map((c) => c.state)).toEqual(['warn', 'ok', 'na', 'na']);
  });

  it('shows documents from KAP files with versions and file actions', async () => {
    const h = liveHub();
    const list = liveDocumentsScreen(h, UD_DEFAULT, () => {});
    expect(table(list).rows!.map((r) => r.cells[0].v)).toEqual(['sandbox_docs:Broken.docx', 'sandbox_docs:Guide.pdf']);
    const id = 'sandbox_docs:Guide.pdf';
    const ov = liveDocumentScreen(h, id, undefined, null);
    // only what KAP knows: no session-only or unreported rows, no tabs that could only say "not available"
    expect(formVal(ov, 'Classification')).toBeUndefined();
    expect(formVal(ov, 'Language and pages')).toBeUndefined();
    expect(ov.head.tabs!.map((t) => t.value)).not.toContain('content');
    expect(ov.head.acts!.map((a) => a.l)).toEqual(['Download', 'Reprocess', 'Delete']);
    ov.head.acts![0].f();
    expect(h.calls.writes[0]).toEqual(['download', id]);
    ov.head.acts![2].f();
    expect(await h.calls.confirms[0].fn()).toBe('');
    expect(h.calls.go).toContain('unstructured');
    const vs = table(liveDocumentScreen(h, id, 'versions', null));
    expect(vs.rows!.map((r) => [r.cells[0].v, r.cells[5].v])).toEqual([['v2', 'Current'], ['v1', '—']]);
    expect(formVal(liveDocumentScreen(h, id, 'content', null), 'Extracted content')?.v).toBe('Not available from KAP');
    // not loaded yet: nothing from the sample data
    expect(liveDocumentScreen(h, 'sandbox_docs:Missing.pdf', undefined, null).sections).toEqual([]);
  });

  it('manages KAP entity types and keeps relationship types session-only', async () => {
    const h = liveHub();
    const m = liveEntitiesScreen(h, { tab: 'types', setTab: () => {}, setType: () => {}, setSel: () => {} });
    const card = (m.sections[0].custom as React.ReactElement<{ items: EntityTypeItem[] }>).props.items[0];
    expect([card.name, card.attrs.length, card.attrs.filter((a) => a.req).map((a) => a.n).join(', '), card.rels, card.collections.map((c) => c.n).join(', ')]).toEqual(['Customer', 4, 'customer_id', 0, 'sandbox_docs']);
    expect(m.head.stats!.map((s) => s.k)).toEqual(['Entity types', 'Attributes', 'Collections extracting', 'Agents using them']);
    const row = { acts: [{ f: card.addAttr! }, { f: card.edit! }, { f: card.del! }] };
    m.head.add!.f();
    expect(await h.calls.forms[0].save({ n: 'Sup plier', idn: 'x' })).toMatch(/no spaces/);
    expect(await h.calls.forms[0].save({ n: 'Supplier', d: 'Suppliers', idn: 'supplier_id', idt: 'Text' })).toBe('');
    expect(h.calls.writes[0][0]).toBe('createEntityType');
    // add an attribute: PATCH with the whole schema
    row.acts![0].f();
    expect(await h.calls.forms[1].save({ n: 'vip', ty: 'Boolean', req: 'No' })).toBe('');
    const [, name, body] = h.calls.writes[1] as [string, string, { schema: { properties: Record<string, unknown> } }];
    expect(name).toBe('Customer');
    expect(Object.keys(body.schema.properties)).toEqual(['customer_id', 'since', 'segment', 'revenue', 'vip']);
    // delete is blocked while a collection uses the type
    row.acts![2].f();
    expect(h.calls.forms[2].title).toBe('Delete entity type Customer?');
    expect(h.calls.writes).toHaveLength(2);

    expect(liveEntitiesScreen(h, { tab: 'rels', setTab: () => {}, setType: () => {}, setSel: () => {} }).sections[0].note).toMatch(/session/);
    const inst = liveEntitiesScreen(h, { tab: 'inst', setTab: () => {}, setType: () => {}, setSel: () => {} });
    expect(inst.sections[0].callout).toMatch(/does not list the entities/);
    const ag = liveEntitiesScreen(h, { tab: 'agents', setTab: () => {}, setType: () => {}, setSel: () => {} }).sections[0].custom as React.ReactElement<{ items: LinkItem[] }>;
    expect(ag.props.items.map((i) => [i.name, i.sub, i.side])).toEqual([['sbx_research_agent', 'Collections sandbox_docs', 'Customer']]);
  });
});
