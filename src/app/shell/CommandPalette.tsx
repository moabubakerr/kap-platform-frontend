/**
 * Ctrl+K: jump to any page this account may open, run a common action, open a
 * live agent by name, or open a job by its ID. Built from the same navigation
 * as the sidebar, so it never offers a page the sidebar hides.
 */
import * as React from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Bot, Plus, Search, Waypoints, type LucideIcon } from 'lucide-react';
import { fetchAgents } from '@/api/platformLive';
import type { NavGroup } from '@/v35/screens';
import { cn } from '@/lib/utils';

type Item = { head?: string; name: string; desc: string; icon: LucideIcon; to: string; kind: string; mono?: boolean };

export function CommandPalette({ open, onOpenChange, base, groups, tenantId }: { open: boolean; onOpenChange: (o: boolean) => void; base: string; groups: NavGroup[]; tenantId?: string | null }) {
  const nav = useNavigate();
  const [q, setQ] = React.useState('');
  const [idx, setIdx] = React.useState(0);
  const listRef = React.useRef<HTMLDivElement>(null);
  const agents = useQuery({ queryKey: ['pg-agents', tenantId], queryFn: () => fetchAgents(tenantId!), enabled: open && !!tenantId, staleTime: 60_000 });

  const all: Item[] = React.useMemo(() => {
    const keys = new Set(groups.flatMap((g) => g.items.map((i) => i.key)));
    const to = (p: string) => (p ? `${base}/${p}` : base);
    const actions: Item[] = [
      ...(keys.has('agents') ? [{ name: 'Create agent', desc: 'Agent wizard', icon: Plus, to: to('agents?create=1'), kind: 'Action' }] : []),
      ...(keys.has('collections') ? [{ name: 'Create collection', desc: 'Files from a data source, processed by a pipeline', icon: Plus, to: to('collections?create=1'), kind: 'Action' }] : []),
      ...(keys.has('playground') ? [{ name: 'Ask an agent', desc: 'Playground', icon: Plus, to: to('playground'), kind: 'Action' }] : []),
    ];
    const pages: Item[] = groups.flatMap((g) => g.items.map((i) => ({ name: i.label, desc: g.label, icon: i.icon, to: to(i.path), kind: 'Page' })));
    const ag: Item[] = (agents.data?.items ?? []).map((a) => ({ name: a.name, desc: `Agent · ${a.collections.join(', ') || 'no collections'}`, icon: Bot, to: to(`agents/${encodeURIComponent(a.name)}`), kind: 'Agent', mono: true }));
    const head = (xs: Item[], h: string) => xs.map((x, i) => (i === 0 ? { ...x, head: h } : x));
    return [...head(actions, 'Actions'), ...head(pages, 'Pages'), ...head(ag, 'Agents')];
  }, [groups, base, agents.data]);

  const items = React.useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return all;
    const hit = all.filter((i) => `${i.name} ${i.desc} ${i.kind}`.toLowerCase().includes(s)).map((h) => ({ ...h, head: undefined }));
    // something that looks like a job ID: offer to open it
    const job: Item[] = /^[0-9a-f-]{6,}$/i.test(s) && groups.some((g) => g.items.some((i) => i.key === 'jobs')) ? [{ name: s, desc: 'Open this job', icon: Waypoints, to: `${base}/monitoring/runs/${s}`, kind: 'Job', mono: true }] : [];
    return [...job, ...hit].map((h, i) => ({ ...h, head: i === 0 ? 'Results' : undefined }));
  }, [q, all, groups, base]);

  React.useEffect(() => {
    setIdx(0);
  }, [q, open]);
  React.useEffect(() => {
    listRef.current?.querySelector(`#cp-opt-${idx}`)?.scrollIntoView({ block: 'nearest' });
  }, [idx]);

  const go = (i: Item) => {
    onOpenChange(false);
    setQ('');
    nav(i.to);
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[79] bg-[rgba(31,26,28,.28)]" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed left-1/2 top-20 z-[80] w-[640px] max-w-[calc(100vw-32px)] -translate-x-1/2 overflow-hidden rounded-[12px] border border-line-subtle bg-surface shadow-xl outline-none"
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setIdx((i) => Math.min(items.length - 1, i + 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setIdx((i) => Math.max(0, i - 1));
            } else if (e.key === 'Enter' && items[idx]) {
              e.preventDefault();
              go(items[idx]);
            }
          }}
        >
          <Dialog.Title className="sr-only">Go to</Dialog.Title>
          <div className="flex items-center gap-2.5 border-b border-line-subtle px-4 py-3.5 text-ink-muted">
            <Search size={15} />
            <input
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Page, action, agent or job ID"
              role="combobox"
              aria-expanded
              aria-controls="cp-list"
              aria-activedescendant={items[idx] ? `cp-opt-${idx}` : undefined}
              className="flex-1 bg-transparent text-[15px] text-ink-strong outline-none placeholder:text-ink-subtle"
            />
            <span className="rounded-card border border-line px-1.5 py-0.5 font-mono text-[11px]">Esc</span>
          </div>
          <div ref={listRef} id="cp-list" role="listbox" className="max-h-[420px] overflow-auto p-1.5">
            {items.length === 0 && <div className="px-3 py-6 text-center text-[13px] text-ink-muted">Nothing matches “{q}”</div>}
            {items.map((it, i) => (
              <React.Fragment key={it.kind + it.to + i}>
                {it.head && <div className="px-2.5 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-[.06em] text-ink-subtle">{it.head}</div>}
                <button
                  id={`cp-opt-${i}`}
                  role="option"
                  aria-selected={i === idx}
                  tabIndex={-1}
                  onMouseEnter={() => setIdx(i)}
                  onClick={() => go(it)}
                  className={cn('flex w-full items-center gap-2.5 rounded-sm px-2.5 py-2 text-left', i === idx ? 'bg-brand-tint' : 'hover:bg-surface-hover')}
                >
                  <it.icon size={15} className="flex-none text-ink-muted" />
                  <span className={cn('whitespace-nowrap text-[13.5px] text-ink-strong', it.mono && 'font-mono')}>{it.name}</span>
                  <span className="ellipsis flex-1 text-xs text-ink-muted">{it.desc}</span>
                  <span className="whitespace-nowrap text-[11.5px] text-ink-subtle">{it.kind}</span>
                </button>
              </React.Fragment>
            ))}
          </div>
          <div className="flex gap-4 border-t border-line-subtle bg-surface-sunken px-4 py-2 text-[11.5px] text-ink-subtle">
            <span>Enter to open</span>
            <span>↑ ↓ to move</span>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
