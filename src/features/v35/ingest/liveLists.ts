/**
 * Data Sources and Ingestion Pipelines on a live tenant: the same filters as
 * the tables in `build.ts`, shown as cards with their figures, and figure
 * tiles in the header. The sample tenants keep the tables.
 */
import { AlertTriangle, Cable, CheckCircle2, Database, FileText, HardDrive, ListChecks, PowerOff, Workflow, XCircle } from 'lucide-react';
import { act } from '@/engine/build';
import type { CardItem, ScreenModel } from '@/engine/types';
import { ageDays, pipesScreen, runActs, sourcesScreen, type IngestCtx, type ListFilters } from './build';
import { kapOfPipe, kapOfSource } from './fromKap';
import { ihLoc, kindOf, runsOf, srcP, stP, usesSource } from './logic';
import { pgOfSource } from './pgView';

const nf = (n: number) => n.toLocaleString('en-US');

export function liveSourcesScreen(c: IngestCtx, F: ListFilters, setF: (f: ListFilters) => void): ScreenModel {
  const m = sourcesScreen(c, F, setF);
  const { H } = c;
  const keys = new Set((m.sections[0].rows ?? []).map((r) => r.key.slice(2)));
  // deactivated sources (KAP keeps them after Delete) are hidden unless asked for
  const showDis = F.dis === '1' || F.st === 'Disabled';
  const matching = H.sources.filter((s) => keys.has(s.id));
  const list = showDis ? matching : matching.filter((s) => s.st !== 'Disabled');
  const nDis = matching.length - matching.filter((s) => s.st !== 'Disabled').length;
  const n = (st: string) => H.sources.filter((s) => s.st === st).length;
  return {
    ...m,
    head: {
      ...m.head,
      icon: Cable,
      stats: H.sources.length
        ? [
            { k: 'Data sources', v: nf(H.sources.length), c: 'var(--brand)', icon: Cable },
            { k: 'Connected', v: nf(n('Connected')), c: 'var(--success)', icon: CheckCircle2 },
            { k: 'Failing checks', v: nf(n('Failed')), c: n('Failed') ? 'var(--danger)' : 'var(--neutral-500)', icon: XCircle },
            { k: 'Disabled', v: nf(n('Disabled')), c: 'var(--neutral-500)', icon: PowerOff },
          ]
        : undefined,
    },
    sections: [
      {
        sacts: nDis || F.dis === '1' ? [act(showDis ? 'Hide disabled' : `Show disabled (${nf(nDis)})`, () => setF({ ...F, dis: showDis ? '' : '1', st: showDis && F.st === 'Disabled' ? '' : F.st ?? '' }), 'ghost')] : [],
        empty: !showDis && nDis && !list.length ? `No active data sources. ${nf(nDis)} disabled ${nDis === 1 ? 'one is' : 'ones are'} hidden.` : m.sections[0].empty,
        cards: list.map((s): CardItem => {
          const K = kapOfSource(s);
          const pg = pgOfSource(s);
          const pipes = H.pipelines.filter((p) => usesSource(p, s.id));
          const colls = [...new Set(pipes.flatMap((p) => p.v.colls ?? []))];
          const fsKap = !!K && K.type !== 's3';
          return {
            key: `s:${s.id}`,
            title: s.id,
            sub: s.err || s.desc || ihLoc(s),
            tag: s.type,
            icon: pg ? Database : K?.type === 's3' ? Cable : HardDrive,
            accent: s.st === 'Connected' ? 'var(--success)' : s.st === 'Failed' ? 'var(--danger)' : 'var(--neutral-500)',
            figures: pg
              ? [{ k: 'Datasets', v: nf(pg.datasets) }, { k: 'Last check', v: s.chk }]
              : [{ k: 'Collections', v: nf(colls.length) }, { k: 'Last check', v: s.chk }],
            chips: colls,
            facts: [{ k: 'Location', v: ihLoc(s) }],
            status: srcP(s.st),
            acts: [
              ...(c.canData && !fsKap && !pg ? [act('Check', () => c.a.testSource(s))] : []),
              ...(K?.type === 's3' && c.canData && c.go.newCollection && s.st !== 'Disabled' ? [act('Create collection', () => c.go.newCollection!(s.id), 'primary')] : []),
            ],
            onClick: () => c.go.source(s.id),
          };
        }),
      },
    ],
  };
}

export function livePipesScreen(c: IngestCtx, F: ListFilters, setF: (f: ListFilters) => void): ScreenModel {
  const m = pipesScreen(c, F, setF);
  const { H } = c;
  const keys = new Set((m.sections[0].rows ?? []).map((r) => r.key.slice(2)));
  const list = H.pipelines.filter((p) => keys.has(p.id));
  const week = H.runs.filter((r) => ageDays(r.start) <= 7);
  const failed = week.filter((r) => r.st === 'Failed' || r.st === 'Partially succeeded').length;
  return {
    ...m,
    head: {
      ...m.head,
      icon: Workflow,
      stats: H.pipelines.length
        ? [
            { k: 'Pipelines', v: nf(H.pipelines.length), c: 'var(--brand)', icon: Workflow, sub: `${nf(H.pipelines.filter((p) => p.on).length)} active` },
            { k: 'Runs · 7 days', v: nf(week.length), c: 'var(--info)', icon: ListChecks },
            { k: 'Failed runs · 7 days', v: nf(failed), c: failed ? 'var(--danger)' : 'var(--neutral-500)', icon: AlertTriangle },
          ]
        : undefined,
    },
    sections: [
      {
        empty: m.sections[0].empty,
        cards: list.map((p): CardItem => {
          const K = kapOfPipe(p);
          const kind = kindOf(H, p.v);
          const ind = kind === 'Structured';
          const runs = runsOf(H, p.id);
          const r7 = runs.filter((r) => ageDays(r.start) <= 7);
          const lr = runs[0];
          const steps = ind ? p.v.sSteps ?? [] : p.v.uSteps ?? [];
          const ra = runActs(c, p);
          return {
            key: `p:${p.id}`,
            title: p.id,
            sub: p.desc || (ind ? 'Loads structured data' : 'Processes unstructured data'),
            tag: ind ? 'Structured data' : kind === 'Unstructured' ? 'Unstructured data' : kind,
            icon: ind ? ListChecks : FileText,
            accent: !p.on ? 'var(--neutral-500)' : ind ? 'var(--success)' : 'var(--info)',
            figures: [
              { k: 'Runs · 7 d', v: nf(r7.length) },
              { k: 'Failed', v: nf(r7.filter((r) => r.st === 'Failed' || r.st === 'Partially succeeded').length) },
              { k: 'Steps', v: nf(steps.length) },
            ],
            // the processing steps, in order
            chips: steps.map((s, i) => `${i + 1}. ${s}`),
            facts: [
              { k: 'Data sources', v: K ? K.conns.join(', ') || 'None yet' : p.v.src || '—' },
              { k: 'Last run', v: lr ? `${lr.st} · ${lr.start}` : 'Never' },
            ],
            status: lr ? [stP(lr.st), lr.st] : p.on ? ['draft', 'No runs'] : ['draft', 'Deleted'],
            acts: ra.acts.map((x) => ({ ...x, l: x.l === 'Upload and run' ? 'Upload' : 'Run now' })),
            onClick: () => c.go.pipe(p.id),
          };
        }),
      },
    ],
  };
}
