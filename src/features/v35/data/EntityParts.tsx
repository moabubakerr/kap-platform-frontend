/**
 * Business Entities (live tenant): each entity type as a card with its
 * attributes (required ones marked, removable), the collections that extract
 * it, and its actions.
 */
import { Database, Pencil, Plus, Shapes, Star, Trash2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export interface EntityTypeItem {
  name: string;
  description: string;
  updated: string;
  attrs: { n: string; ty: string; req: boolean; hint?: string; remove?: () => void }[];
  collections: { n: string; open: () => void }[];
  rels: number;
  addAttr?: () => void;
  edit?: () => void;
  del?: () => void;
}

export function EntityTypeCards({ items, empty }: { items: EntityTypeItem[]; empty: string }) {
  if (!items.length) return <div className="card px-5 py-10 text-center text-[13px] text-ink-muted">{empty}</div>;
  return (
    <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fill,minmax(min(100%,380px),1fr))' }}>
      {items.map((e) => (
        <section key={e.name} className="card group flex flex-col gap-4 p-5">
          <div className="flex items-start gap-3">
            <span aria-hidden className="grid h-10 w-10 flex-none place-items-center rounded-lg" style={{ background: 'color-mix(in srgb, var(--warning) 13%, transparent)', color: 'var(--warning)' }}>
              <Shapes size={19} strokeWidth={1.75} />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="ellipsis text-[15.5px] font-semibold text-ink-strong">{e.name}</span>
                <span className="text-[11.5px] text-ink-subtle">updated {e.updated}</span>
              </div>
              {e.description ? <div className="mt-0.5 line-clamp-2 text-[13px] text-ink-muted">{e.description}</div> : <div className="mt-0.5 text-[13px] italic text-ink-subtle">No description</div>}
            </div>
            {(e.edit || e.del) && (
              <div className="-mr-1.5 -mt-1 flex flex-none opacity-60 transition-opacity group-hover:opacity-100">
                {e.edit && (
                  <button type="button" aria-label={`Edit ${e.name}`} title="Edit" onClick={e.edit} className="rounded-md p-1.5 text-ink-muted hover:bg-surface-hover hover:text-ink-strong">
                    <Pencil size={14} />
                  </button>
                )}
                {e.del && (
                  <button type="button" aria-label={`Delete ${e.name}`} title="Delete" onClick={e.del} className="rounded-md p-1.5 text-ink-muted hover:bg-surface-hover hover:text-danger-fg">
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
            )}
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[11.5px] font-semibold uppercase tracking-[.05em] text-ink-muted">Attributes · {e.attrs.length}</span>
              {e.addAttr && (
                <Button size="xs" variant="quiet" onClick={e.addAttr}>
                  <Plus size={13} /> Add
                </Button>
              )}
            </div>
            {e.attrs.length ? (
              <div className="flex flex-wrap gap-1.5">
                {e.attrs.map((a) => (
                  <span key={a.n} title={a.hint || undefined} className={cn('inline-flex items-center gap-1.5 rounded-lg border py-1 pl-2.5 pr-1.5 text-[12.5px]', a.req ? 'border-brand/40 bg-brand-tint' : 'border-line-subtle bg-surface-sunken')}>
                    {a.req && <Star size={11} className="text-brand" aria-label="Required" />}
                    <span className="font-mono font-semibold text-ink-strong">{a.n}</span>
                    <span className="text-ink-muted">{a.ty}</span>
                    {a.remove && (
                      <button type="button" aria-label={`Remove ${a.n}`} onClick={a.remove} className="rounded p-0.5 text-ink-subtle hover:bg-black/5 hover:text-danger-fg">
                        <X size={12} />
                      </button>
                    )}
                  </span>
                ))}
              </div>
            ) : (
              <span className="text-[13px] text-ink-subtle">None</span>
            )}
          </div>

          <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-line-subtle pt-3 text-[12.5px]">
            <Database size={14} className="text-ink-muted" />
            {e.collections.length ? (
              e.collections.map((c) => (
                <button key={c.n} type="button" onClick={c.open} className="rounded-full bg-success-bg px-2.5 py-0.5 font-medium text-success-fg hover:underline">
                  {c.n}
                </button>
              ))
            ) : (
              <span className="text-ink-subtle">No collection extracts it</span>
            )}
            {e.rels > 0 && <span className="ml-auto text-ink-muted">{e.rels} relationship {e.rels === 1 ? 'type' : 'types'}</span>}
          </div>
        </section>
      ))}
    </div>
  );
}
