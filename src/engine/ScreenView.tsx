/**
 * Renders a v35 ScreenModel: page header (title, status, actions, tabs),
 * filter bar, and sections — stats, table (with a details panel), form,
 * timeline, diagram, callout, pager, or custom content.
 * Port of the prototype's `paHead` header and `iamScr` template.
 */
import * as React from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { ChevronRight, Info, Lock, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Tabs } from '@/components/ui/tabs';
import { StatusPill, type Status } from '@/components/ui/status-pill';
import { EmptyState, Skeleton } from '@/components/common/primitives';
import { Tooltip } from '@/components/ui/menu';
import { isDestructive } from '@/lib/friendlyError';
import { Diagram } from './Diagram';
import type { Action, Cell, DsStatus, FilterField, Filters, PageHead, Row, ScreenModel, Section } from './types';

const DS_TO_STATUS: Record<DsStatus, Status> = { draft: 'draft', submitted: 'running', review: 'warning', approved: 'approved', rejected: 'rejected', hold: 'hold' };

export function DsPill({ p }: { p: [DsStatus, string] }) {
  return <StatusPill status={DS_TO_STATUS[p[0]] ?? 'draft'} label={p[1]} />;
}

const danger = (a: Action) => a.v === 'danger' || (a.v !== 'primary' && isDestructive(a.l));

function ActButton({ a, size = 'sm' }: { a: Action; size?: 'sm' | 'xs' }) {
  const variant = danger(a) ? 'danger' : a.v === 'secondary' ? 'secondary' : a.v === 'ghost' ? 'ghost' : a.v === 'primary' ? 'primary' : 'outline';
  return (
    <Button size={size} variant={variant} onClick={a.f}>
      {a.l}
    </Button>
  );
}

function LinkAct({ a }: { a: Action }) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        a.f();
      }}
      className={cn('ml-3 inline-block rounded px-1 py-0.5 text-[12.5px] font-medium', danger(a) ? 'text-danger-fg hover:bg-danger-bg' : 'text-brand hover:bg-brand-tint')}
    >
      {a.l}
    </button>
  );
}

/** An info icon whose text shows on hover and on keyboard focus. */
function TipIcon({ text }: { text: string }) {
  return (
    <Tooltip content={text}>
      <button type="button" aria-label={text} className="inline-flex cursor-help rounded text-ink-muted focus-visible:shadow-focus">
        <Info size={15} />
      </button>
    </Tooltip>
  );
}

/** Enter / Space on a focusable row or line runs its click. */
const keyActivate = (f?: () => void) =>
  f
    ? (e: React.KeyboardEvent) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          f();
        }
      }
    : undefined;

// ------------------------------------------------------------------ header
export function PageHeadView({ head: h }: { head: PageHead }) {
  // "Back to …" repeats the breadcrumb (which links back); keep the header for real actions.
  const head = { ...h, acts: h.acts?.filter((a) => !/^back to\b/i.test(a.l)) };
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3.5">
          {head.icon && (
            <span aria-hidden className="grid h-11 w-11 flex-none place-items-center rounded-xl text-white shadow-sm" style={{ background: 'linear-gradient(135deg, var(--brand), color-mix(in srgb, var(--brand) 70%, #000))' }}>
              <head.icon size={21} strokeWidth={1.75} />
            </span>
          )}
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="h1">{head.title}</h1>
            {head.status && <DsPill p={head.status} />}
          </div>
          {head.sub && <div className="mt-0.5 text-ink-muted">{head.sub}</div>}
          {head.refs && head.refs.length > 0 && (
            <div className="mt-1.5 flex flex-wrap items-center gap-x-5 gap-y-1 text-[13px]">
              {head.refs.map((r) => (
                <span key={r.k} className="inline-flex items-center gap-1.5" title={r.sub}>
                  <span className="text-ink-muted">{r.k}</span>
                  {r.f ? (
                    <button type="button" onClick={r.f} className="font-medium text-brand hover:underline">
                      {r.v}
                    </button>
                  ) : (
                    <span className="font-medium text-ink-strong">{r.v}</span>
                  )}
                </span>
              ))}
            </div>
          )}
        </div>
        </div>
        {(head.add || (head.acts && head.acts.length > 0)) && (
          <div className="flex flex-wrap items-center gap-2">
            {head.acts?.map((a) => <ActButton key={a.l} a={a} />)}
            {head.add && <ActButton a={{ ...head.add, v: 'primary' }} />}
          </div>
        )}
      </div>
      {head.tabs && head.tabs.length > 0 && <Tabs items={head.tabs} value={head.tab ?? head.tabs[0].value} onChange={(v) => head.setTab?.(v)} />}
      {head.stats && head.stats.length > 0 && (
        <div className="mt-1">
          <StatsStrip stats={head.stats} />
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ filters
const inputCls = 'h-[34px] w-full min-w-0 rounded-sm border border-line bg-surface px-2 text-[13px] text-ink-body outline-none focus-visible:shadow-focus';

function Field({ f }: { f: FilterField }) {
  return (
    <label className="flex min-w-[150px] flex-[1_1_150px] flex-col gap-1 text-xs text-ink-muted">
      <span>{f.label}</span>
      {f.date ? (
        <input type="date" value={f.value} onChange={(e) => f.onChange(e.target.value)} className={inputCls} />
      ) : (
        <select value={f.value} onChange={(e) => f.onChange(e.target.value)} className={inputCls}>
          {(f.options ?? []).map((o) => (
            <option key={o}>{o}</option>
          ))}
        </select>
      )}
    </label>
  );
}

function FilterBar({ f }: { f: Filters }) {
  const [adv, setAdv] = React.useState(false);
  return (
    <div className="card flex flex-col gap-2.5 px-3.5 py-3">
      <div className="flex flex-wrap items-end gap-2.5">
        <label className="flex min-w-[200px] flex-[2_1_240px] flex-col gap-1 text-xs text-ink-muted">
          <span>{f.qLabel ?? 'Search'}</span>
          <input type="search" value={f.q} placeholder={f.qPlaceholder} onChange={(e) => f.setQ(e.target.value)} className={inputCls} />
        </label>
        {f.main.map((x) => (
          <Field key={x.label} f={x} />
        ))}
        <div className="flex items-center gap-2">
          {f.adv && f.adv.length > 0 && (
            <Button size="sm" variant="outline" onClick={() => setAdv((v) => !v)}>
              {f.advLabel ?? 'More filters'}
            </Button>
          )}
          {f.chips && f.chips.length > 0 && f.clear && (
            <Button size="sm" variant="ghost" onClick={f.clear}>
              Clear all
            </Button>
          )}
        </div>
      </div>
      {adv && f.adv && (
        <div className="flex flex-wrap gap-2.5 border-t border-line-subtle pt-2.5">
          {f.adv.map((x) => (
            <Field key={x.label} f={x} />
          ))}
        </div>
      )}
      {(f.count || (f.chips && f.chips.length > 0)) && (
        <div className="flex flex-wrap items-center gap-1.5 text-[12.5px]">
          {f.count && <span className="mr-1 text-ink-muted">{f.count}</span>}
          {f.chips?.map((c) => (
            <span key={c.l} className="inline-flex h-[26px] items-center gap-1 rounded-[13px] bg-brand-tint pl-2.5 pr-1 font-medium text-brand">
              {c.l}
              <button type="button" aria-label="Remove filter" onClick={c.x} className="flex rounded-[10px] p-0.5">
                <X size={12} />
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ sections
/** A thin horizontal meter (0–1): green at or above the goal, amber above half, red below. */
export function Meter({ v, goal = 0.8, wide }: { v: number | null | undefined; goal?: number; wide?: boolean }) {
  if (v == null) return <span className="text-ink-subtle">—</span>;
  const col = v >= goal ? 'var(--success)' : v >= 0.5 ? 'var(--warning)' : 'var(--danger)';
  return (
    <span className="inline-flex items-center gap-2">
      <span className={cn('relative h-1.5 overflow-hidden rounded-full bg-surface-sunken', wide ? 'w-full' : 'w-16')}>
        <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${Math.round(Math.max(0, Math.min(1, v)) * 100)}%`, background: col }} />
        <span aria-hidden className="absolute inset-y-[-2px] w-px bg-ink-subtle" style={{ left: `${goal * 100}%` }} />
      </span>
      <span className="text-[12.5px] font-semibold tabular-nums text-ink-strong">{Math.round(v * 100)}%</span>
    </span>
  );
}

function CellView({ c }: { c: Cell }) {
  if (c.p) return <DsPill p={c.p} />;
  if (c.bar !== undefined) return <Meter v={c.bar} goal={c.barGoal} />;
  return (
    <>
      <div className={c.m ? 'font-mono text-[12.5px] font-semibold text-ink-strong' : undefined}>{c.v}</div>
      {c.sub && <div className="text-xs text-ink-muted">{c.sub}</div>}
    </>
  );
}

const hasDetails = (r: Row) => !!((r.kv && r.kv.length) || (r.lists && r.lists.some((l) => l.items.length)) || (r.perms && r.perms.length));

/** A panel shows only what the row does not: drop detail values already visible in the row. */
function visibleKv(r: Row) {
  if (r.keepKv) return (r.kv ?? []).filter((q) => q.v !== '—');
  const seen = new Set<string>();
  for (const c of r.cells) for (const v of [c.v, c.sub, c.p?.[1]]) if (v) {
    seen.add(String(v));
    String(v).split(' → ').forEach((p) => seen.add(p.trim()));
  }
  return (r.kv ?? []).filter((q) => q.v !== '—' && !seen.has(q.v));
}

function DetailsPanel({ r, onClose }: { r: Row; onClose: () => void }) {
  const kv = visibleKv(r);
  const width = r.perms?.length ? 720 : r.lists?.some((l) => l.items.length) ? 600 : kv.length > 5 ? 520 : 440;
  return (
    <Dialog.Root open onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[80] bg-[rgba(31,26,28,.35)]" />
        <Dialog.Content aria-describedby={undefined} className="fixed left-1/2 top-1/2 z-[81] flex max-h-[calc(100vh-64px)] max-w-[calc(100vw-32px)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-lg bg-surface shadow-xl outline-none" style={{ width }}>
          <div className="flex items-start justify-between gap-3 border-b border-line-subtle px-5 py-4">
            <div>
              <Dialog.Title className={cn('text-[17px] font-semibold text-ink-strong', r.cells[0]?.m && 'font-mono')}>{r.cells[0]?.v}</Dialog.Title>
              {r.cells[0]?.sub && <div className="text-[12.5px] text-ink-muted">{r.cells[0].sub}</div>}
            </div>
            <button type="button" aria-label="Close details" onClick={onClose} className="flex rounded p-1 text-ink-muted hover:text-ink-strong">
              <X size={18} />
            </button>
          </div>
          <div className="flex-1 overflow-auto px-2 pb-4 pt-3">
            {kv.length > 0 && (
              <div className="px-4 pb-2 pt-1">
                {kv.map((q) => (
                  <div key={q.k} className="flex gap-3 border-b border-dashed border-line-subtle py-[5px] text-[13px]">
                    <span className="w-[150px] flex-none text-ink-muted">{q.k}</span>
                    <span className={cn('break-words text-[12.5px]', q.mono && 'font-mono')}>{q.v}</span>
                  </div>
                ))}
              </div>
            )}
            {r.perms && r.perms.length > 0 && (
              <div className="grid gap-x-4 gap-y-1.5 px-4 py-2.5" style={{ gridTemplateColumns: 'repeat(auto-fill,minmax(200px,1fr))' }}>
                {r.perms.map((p) => (
                  <div key={p.p} className={cn('flex items-center gap-2 font-mono text-[12.5px]', p.on ? 'text-ink-strong' : 'text-ink-subtle line-through')}>
                    <span className={p.on ? 'text-success' : 'text-ink-subtle'}>{p.on ? '✓' : '–'}</span>
                    {p.p}
                  </div>
                ))}
              </div>
            )}
            {r.lists?.map((l) => (
              <div key={l.title} className="px-4 pb-1 pt-2">
                <div className="mb-1 text-[13px] font-semibold text-ink-strong">{l.title}</div>
                {l.items.map((it, i) => (
                  <div key={i} className="flex items-center gap-3 border-b border-dashed border-line-subtle py-1 text-[12.5px]">
                    <span className="min-w-[180px] font-mono">{it.a}</span>
                    <span className="min-w-[140px] text-ink-muted">{it.b}</span>
                    <span className="flex-1 text-ink-muted">{it.c}</span>
                    {it.x && (
                      <button type="button" onClick={it.x} className="font-medium text-brand">
                        {it.xl}
                      </button>
                    )}
                  </div>
                ))}
                {!l.items.length && <div className="text-[12.5px] text-ink-muted">{l.empty ?? 'None'}</div>}
              </div>
            ))}
          </div>
          <div className="flex flex-wrap justify-end gap-2 border-t border-line-subtle px-5 py-3">
            {r.acts?.map((a) => <ActButton key={a.l} a={a} />)}
            <Button size="sm" variant="quiet" onClick={onClose}>
              Close
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** Search/filters of the page, so an empty table can say "no match" and offer to clear them. */
type Filtered = { clear: () => void } | null;

function TableSection({ s, filtered }: { s: Section; filtered: Filtered }) {
  const [open, setOpen] = React.useState<string | null>(s.openKey ?? null);
  React.useEffect(() => {
    if (s.openKey) setOpen(s.openKey);
  }, [s.openKey]);
  const rows = s.rows ?? [];
  const panel = (s.mode ?? (rows.some(hasDetails) ? 'panel' : 'inline')) === 'panel';
  // An "Open" action repeats the row click: keep the row click only.
  const inActs = (r: Row) => (panel && hasDetails(r) ? (r.quick ?? []) : [...(r.acts ?? []), ...(r.quick ?? [])].filter((a) => !(r.onClick && a.l === 'Open')));
  const loading = !rows.length && (s.loading || /^loading\b/i.test(s.empty ?? ''));
  const anyActs = rows.some((r) => inActs(r).length || r.lockTip);
  const anyDet = panel && rows.some(hasDetails);
  const openRow = rows.find((r) => r.key === open);
  return (
    <div className="card overflow-auto">
      <table className="w-full min-w-[820px] border-collapse text-[13px]">
        <thead>
          <tr className="bg-surface-sunken text-left text-xs text-ink-muted">
            {(s.cols ?? []).map((c, i) => (
              <th key={i} className="whitespace-nowrap px-3 py-[9px] font-semibold">
                {c}
              </th>
            ))}
            {anyActs && <th className="w-[1%] whitespace-nowrap px-3 py-[9px] text-right font-semibold">Actions</th>}
            {anyDet && (
              <th className="w-[1%] px-3 py-[9px]">
                <span className="sr-only">Details</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const det = panel && hasDetails(r);
            const click = det ? () => setOpen(r.key) : r.onClick;
            return (
              <tr
                key={r.key}
                onClick={click}
                tabIndex={click ? 0 : undefined}
                onKeyDown={keyActivate(click)}
                className={cn('border-t border-line-subtle hover:bg-surface-hover', click && 'cursor-pointer focus-visible:bg-surface-hover focus-visible:outline-none focus-visible:[box-shadow:inset_3px_0_0_var(--brand)]', open === r.key && 'bg-brand-tint')}
                style={open === r.key ? { boxShadow: 'inset 3px 0 0 var(--brand)' } : undefined}
              >
                {r.cells.map((c, i) => (
                  <td key={i} title={c.tip} className="px-3 py-2.5 align-top">
                    <CellView c={c} />
                  </td>
                ))}
                {anyActs && (
                  <td className="whitespace-nowrap px-3 py-1.5 text-right align-middle">
                    {inActs(r).map((a) => (
                      <LinkAct key={a.l} a={a} />
                    ))}
                    {r.lockTip && (
                      <span title={r.lockTip} className="inline-flex text-ink-subtle">
                        <Lock size={13} />
                      </span>
                    )}
                  </td>
                )}
                {anyDet && (
                  <td className="px-3 py-2.5 text-right">
                    {det && (
                      <button type="button" aria-label={`View details: ${r.cells[0]?.v}`} onClick={(e) => { e.stopPropagation(); setOpen(r.key); }} className="inline-flex items-center gap-0.5 whitespace-nowrap rounded px-0.5 py-1 text-[12.5px] text-ink-muted hover:text-brand">
                        Details
                        <ChevronRight size={14} />
                      </button>
                    )}
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
      {loading && (
        <div className="flex flex-col gap-2.5 p-4" aria-busy="true" aria-label={s.empty || 'Loading'}>
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-5 w-full" />
          ))}
        </div>
      )}
      {!rows.length && !loading && (
        <div className="flex flex-col items-center gap-2.5 p-7 text-center text-ink-muted">
          {filtered ? 'Nothing matches your search or filters.' : (s.empty ?? 'Nothing here yet.')}
          {filtered && (
            <Button size="xs" variant="quiet" onClick={filtered.clear}>
              Clear search and filters
            </Button>
          )}
        </div>
      )}
      {openRow && <DetailsPanel r={openRow} onClose={() => setOpen(null)} />}
    </div>
  );
}

function FormSection({ s }: { s: Section }) {
  return (
    <div className="card">
      {(s.rows ?? []).map((r, i) => (
        <div key={r.key} className={cn('grid items-center gap-4 px-4 py-3 text-[13.5px]', i > 0 && 'border-t border-line-subtle')} style={{ gridTemplateColumns: 'minmax(200px,300px) minmax(0,1fr) auto' }}>
          <div className="flex items-center gap-1.5 font-medium text-ink-strong">
            {r.cells[0]?.v}
            {r.cells[0]?.tip && <TipIcon text={r.cells[0].tip} />}
          </div>
          <div className="min-w-0">
            {r.cells[1]?.p ? <DsPill p={r.cells[1].p} /> : <div className="break-words text-ink-body">{r.cells[1]?.v}</div>}
            {r.cells[1]?.sub && <div className="mt-0.5 text-xs text-ink-muted">{r.cells[1].sub}</div>}
          </div>
          <div className="flex items-center justify-end gap-1 whitespace-nowrap text-right">
            {[...(r.acts ?? []), ...(r.quick ?? [])].map((a) => (
              <LinkAct key={a.l} a={a} />
            ))}
            {r.lockTip && (
              <span title={r.lockTip} aria-label={r.lockTip} className="inline-flex text-ink-subtle">
                <Lock size={13} />
              </span>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

const tint = (c: string, pct = 13) => `color-mix(in srgb, ${c} ${pct}%, transparent)`;

/** Key figures as tiles: an icon in the figure's colour (or a colour mark), the label, the value. */
function StatsStrip({ stats }: { stats: NonNullable<Section['stats']> }) {
  return (
    <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(180px,1fr))' }}>
      {stats.map((x) => (
        <div key={x.k} className="card flex items-center gap-3.5 rounded-xl px-4 py-3.5">
          <span aria-hidden className="grid h-10 w-10 flex-none place-items-center rounded-lg" style={{ background: tint(x.c), color: x.c }}>
            {x.icon ? <x.icon size={19} strokeWidth={1.75} /> : <span className="h-2.5 w-2.5 rounded-full" style={{ background: x.c }} />}
          </span>
          <div className="min-w-0">
            <div className="ellipsis text-[12.5px] text-ink-muted">{x.k}</div>
            <div className="text-[22px] font-semibold leading-tight tabular-nums text-ink-strong">{x.v}</div>
            {x.sub && <div className="ellipsis text-[11.5px] text-ink-subtle">{x.sub}</div>}
          </div>
        </div>
      ))}
    </div>
  );
}

/** Key figures in one slim card: label above a small value, separated by hairlines. */
function StatsLine({ stats }: { stats: NonNullable<Section['stats']> }) {
  return (
    <div className="card flex flex-wrap items-stretch overflow-hidden">
      {stats.map((x, i) => (
        <div key={x.k} className={cn('flex min-w-[96px] flex-1 flex-col gap-0.5 px-4 py-2.5', i > 0 && 'border-l border-line-subtle')}>
          <span className="flex items-center gap-1.5 whitespace-nowrap text-[11.5px] text-ink-muted">
            <span aria-hidden className="h-1.5 w-1.5 rounded-full" style={{ background: x.c }} />
            {x.k}
          </span>
          <span className="text-[15px] font-semibold tabular-nums text-ink-strong">{x.v}</span>
        </div>
      ))}
    </div>
  );
}

function Timeline({ spans }: { spans: NonNullable<Section['tl']> }) {
  return (
    <div className="card overflow-hidden">
      {spans.map((t, i) => (
        <div
          key={i}
          onClick={t.onClick}
          role={t.onClick ? 'button' : undefined}
          tabIndex={t.onClick ? 0 : undefined}
          aria-pressed={t.onClick ? !!t.selected : undefined}
          onKeyDown={keyActivate(t.onClick)}
          className={cn('grid items-center gap-3.5 border-t border-line-subtle px-3.5 py-[7px] text-[12.5px] first:border-t-0', t.onClick && 'cursor-pointer hover:bg-surface-hover focus-visible:bg-surface-hover focus-visible:outline-none', t.selected && 'bg-brand-tint')}
          style={{ gridTemplateColumns: '260px minmax(0,1fr) 76px' }}
        >
          <div className="min-w-0">
            <div className="ellipsis font-semibold text-ink-strong">{t.n}</div>
            {t.sub && <div className="ellipsis text-[11.5px] text-ink-muted">{t.sub}</div>}
          </div>
          <div className="relative h-3 rounded-[3px] bg-surface-sunken">
            <div className="absolute inset-y-0 rounded-[3px]" style={{ left: t.l, width: t.w, background: t.c }} />
          </div>
          <div className="text-right font-mono text-xs text-ink-body">{t.d}</div>
        </div>
      ))}
    </div>
  );
}

function CardGrid({ s, filtered }: { s: Section; filtered: Filtered }) {
  const items = s.cards ?? [];
  if (!items.length) {
    const loading = s.loading || /^loading\b/i.test(s.empty ?? '');
    return (
      <div className="card flex flex-col items-center gap-2.5 p-8 text-center text-ink-muted">
        {loading ? (
          <div className="grid w-full gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill,minmax(280px,1fr))' }}>
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-[150px]" />
            ))}
          </div>
        ) : filtered ? (
          <>
            Nothing matches your search or filters.
            <Button size="xs" variant="quiet" onClick={filtered.clear}>
              Clear search and filters
            </Button>
          </>
        ) : (
          (s.empty ?? 'Nothing here yet.')
        )}
      </div>
    );
  }
  return (
    <div className="grid gap-4" style={{ gridTemplateColumns: `repeat(auto-fill,minmax(min(100%,${s.cardMin ?? 320}px),1fr))` }}>
      {items.map((it) => {
        const accent = it.accent ?? 'var(--brand)';
        return (
        <div
          key={it.key}
          onClick={it.onClick}
          tabIndex={it.onClick ? 0 : undefined}
          role={it.onClick ? 'link' : undefined}
          onKeyDown={keyActivate(it.onClick)}
          className={cn(
            'card group relative flex flex-col gap-3.5 overflow-hidden rounded-xl p-5 transition-all duration-150',
            it.onClick && 'cursor-pointer hover:-translate-y-0.5 hover:shadow-[0_8px_24px_-12px_rgba(0,0,0,.25)] focus-visible:shadow-focus focus-visible:outline-none',
          )}
        >
          <span aria-hidden className="absolute inset-x-0 top-0 h-[3px] opacity-0 transition-opacity group-hover:opacity-100" style={{ background: accent }} />
          <div className="flex items-start gap-3">
            {it.icon && (
              <span aria-hidden className="grid h-10 w-10 flex-none place-items-center rounded-lg" style={{ background: tint(accent), color: accent }}>
                <it.icon size={19} strokeWidth={1.75} />
              </span>
            )}
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="min-w-0 break-words text-[15.5px] font-semibold leading-snug text-ink-strong">{it.title}</span>
                {it.tag && <span className="whitespace-nowrap rounded-full border border-line-subtle px-2 py-px text-[11px] font-medium text-ink-muted">{it.tag}</span>}
              </div>
              {it.sub && <div className="mt-1 line-clamp-2 text-[13px] leading-snug text-ink-muted">{it.sub}</div>}
            </div>
          </div>
          {it.figures && it.figures.length > 0 && (
            <div className="grid rounded-lg bg-surface-sunken" style={{ gridTemplateColumns: `repeat(${it.figures.length},minmax(0,1fr))` }}>
              {it.figures.map((f, i) => (
                <div key={f.k} className={cn('flex min-w-0 flex-col px-3 py-2.5', i > 0 && 'border-l border-line-subtle')}>
                  <span className="ellipsis text-[17px] font-semibold tabular-nums text-ink-strong">{f.v}</span>
                  <span className="ellipsis text-[11.5px] text-ink-muted">{f.k}</span>
                </div>
              ))}
            </div>
          )}
          {it.chips && it.chips.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {it.chips.map((ch) => (
                <span key={ch} className="max-w-full truncate rounded-full px-2.5 py-0.5 text-[11.5px] font-medium" style={{ background: tint(accent, 10), color: accent }}>
                  {ch}
                </span>
              ))}
            </div>
          )}
          {it.meter && (
            <div className="flex flex-col gap-1">
              <span className="text-[12px] text-ink-muted">{it.meter.label}</span>
              <Meter v={it.meter.v} goal={it.meter.goal} wide />
            </div>
          )}
          {it.facts && it.facts.length > 0 && (
            <dl className="m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-[12.5px]">
              {it.facts.map((f) => (
                <React.Fragment key={f.k}>
                  <dt className="text-ink-muted">{f.k}</dt>
                  <dd className="m-0 truncate text-ink-body">{f.v}</dd>
                </React.Fragment>
              ))}
            </dl>
          )}
          <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-line-subtle pt-3">
            {it.status ? <DsPill p={it.status} /> : <span />}
            <span className="min-w-0 flex-1" />
            {it.acts?.map((a) => (
              <span key={a.l} onClick={(e) => e.stopPropagation()}>
                <ActButton a={a} size="xs" />
              </span>
            ))}
          </div>
        </div>
        );
      })}
    </div>
  );
}

function SectionView({ s, filtered = null }: { s: Section; filtered?: Filtered }) {
  const hasTitle = !!(s.title || s.badge || (s.sacts && s.sacts.length));
  // a section with only a message (callout) or a title is not an empty table
  const isTable = !s.form && !s.dgm && !s.tl && !s.stats && !s.custom && !s.cards && (!!s.cols || !!s.rows);
  return (
    <div className="flex flex-col gap-2.5">
      {s.group && <h2 className="mb-0.5 mt-3.5 text-lg font-semibold text-ink-strong">{s.group}</h2>}
      {hasTitle && (
        <div className="flex min-h-[32px] items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-[15px] font-semibold text-ink-strong">
            {s.title}
            {s.badge && <DsPill p={[s.badgeP ?? 'draft', s.badge]} />}
            {s.tip && <TipIcon text={s.tip} />}
          </div>
          <div className="flex items-center gap-2">{s.sacts?.map((a) => <ActButton key={a.l} a={a} />)}</div>
        </div>
      )}
      {/* short status lines only; explanations of how things work are not shown */}
      {s.note && s.note.length <= 90 && <div className="-mt-0.5 text-[13px] text-ink-muted">{s.note}</div>}
      {s.custom}
      {s.dgm && <Diagram spec={s.dgm} />}
      {s.tl && <Timeline spans={s.tl} />}
      {s.stats && (s.statsCompact ? <StatsLine stats={s.stats} /> : <StatsStrip stats={s.stats} />)}
      {s.form && <FormSection s={s} />}
      {s.cards && <CardGrid s={s} filtered={filtered} />}
      {isTable && <TableSection s={s} filtered={filtered} />}
      {s.pager && (
        <div className="flex flex-wrap items-center justify-between gap-3 text-[13px] text-ink-muted">
          <span>{s.pager.l}</span>
          <div className="flex items-center gap-2">
            <span>Rows per page</span>
            <select aria-label="Rows per page" value={s.pager.size} onChange={(e) => s.pager!.setSize(Number(e.target.value))} className="h-[30px] rounded-sm border border-line bg-surface px-1.5 text-[13px]">
              {[10, 25, 50, 100].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
            <Button size="xs" variant="outline" disabled={s.pager.prevOff} onClick={s.pager.prev}>
              Previous
            </Button>
            <span>{s.pager.pg}</span>
            <Button size="xs" variant="outline" disabled={s.pager.nextOff} onClick={s.pager.next}>
              Next
            </Button>
          </div>
        </div>
      )}
      {s.callout && (
        <div className="flex items-start gap-2 rounded-lg bg-info-bg px-4 py-3 text-[13px] text-info">
          <Info size={15} className="mt-px flex-none" />
          <span>{s.callout}</span>
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ screen
const isTableSection = (s: Section) => !s.form && !s.dgm && !s.tl && !s.stats && !s.custom && (!!s.cols || !!s.rows || !!s.cards);
// (card grids count as the page's list too: they get the "nothing matches" state)

export function ScreenView({ model }: { model: ScreenModel }) {
  const f = model.filters;
  const active = !!f && (!!f.q.trim() || (f.chips?.length ?? 0) > 0);
  // The filters apply to the page's first table.
  const filteredAt = active ? model.sections.findIndex(isTableSection) : -1;
  const filtered: Filtered = active
    ? {
        clear: () => {
          f!.setQ('');
          f!.clear?.();
        },
      }
    : null;
  return (
    <div className={cn('flex flex-col gap-5 px-8 pb-12 pt-3', !model.wide && 'max-w-[1440px]')}>
      <PageHeadView head={model.head} />
      {model.denied ? (
        <EmptyState title="You don't have access to this page" body={model.denied} />
      ) : (
        <>
          {model.filters && <FilterBar f={model.filters} />}
          {model.sections.map((s, i) => (
            <SectionView key={i} s={s} filtered={i === filteredAt ? filtered : null} />
          ))}
        </>
      )}
    </div>
  );
}
