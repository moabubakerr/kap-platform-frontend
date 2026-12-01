/**
 * Panels of a collection's pages: whether agents can search it (with Fix),
 * the document groups KAP builds from the folders, and the collections list.
 */
import { AlertTriangle, CheckCircle2, FolderTree, Search } from 'lucide-react';
import { IconTile, PanelBtns, type PanelBtn } from '@/components/common/panels';
import { cn } from '@/lib/utils';

export interface SearchInfo {
  ok: boolean;
  /** what is missing for agents to search it */
  missing: string[];
  fix?: PanelBtn;
  grouping: boolean;
  groups: string[];
  /** how the groups were found, files in the root, … */
  groupsNote: string;
  embedding?: string;
  pipeline: string;
}

/** Can agents search this collection's documents, and how are the documents grouped. */
export function SearchCard({ s, title = 'Search by agents' }: { s: SearchInfo; title?: string }) {
  const shown = s.groups.slice(0, 12);
  return (
    <section className="card flex flex-col gap-4 p-5">
      <h3 className="m-0 text-[15px] font-semibold text-ink-strong">{title}</h3>
      <div className={cn('flex items-start gap-3 rounded-lg px-4 py-3', s.ok ? 'bg-success-bg' : 'bg-warning-bg')}>
        {s.ok ? <CheckCircle2 size={18} className="mt-0.5 flex-none text-success" /> : <AlertTriangle size={18} className="mt-0.5 flex-none text-warning-fg" />}
        <div className="min-w-0 flex-1">
          <div className={cn('text-[14px] font-semibold', s.ok ? 'text-success-fg' : 'text-warning-fg')}>{s.ok ? 'Agents can search it' : 'Agents cannot search it yet'}</div>
          {!s.ok && s.missing.length > 0 && (
            <ul className="m-0 mt-1 list-disc pl-4 text-[12.5px] text-warning-fg">
              {s.missing.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          )}
        </div>
        <PanelBtns acts={s.fix ? [{ ...s.fix, v: 'primary' }] : undefined} />
      </div>
      <div className="flex items-start gap-3">
        <IconTile icon={FolderTree} tone="var(--info)" />
        <div className="min-w-0 flex-1">
          <div className="text-[12px] text-ink-muted">Document groups</div>
          {!s.grouping ? (
            <div className="mt-0.5 text-[13.5px] text-ink-strong">Grouping is off</div>
          ) : s.groups.length ? (
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {shown.map((g) => (
                <span key={g} className="rounded-full bg-surface-sunken px-2.5 py-0.5 font-mono text-[12px] text-ink-body">
                  {g}
                </span>
              ))}
              {s.groups.length > shown.length && <span className="px-1 text-[12px] text-ink-muted">+{s.groups.length - shown.length} more</span>}
            </div>
          ) : (
            <div className="mt-0.5 text-[13.5px] text-ink-strong">No folders found</div>
          )}
          {s.grouping && s.groupsNote && <div className="mt-1.5 text-[12px] text-ink-muted">{s.groupsNote}</div>}
        </div>
      </div>
      <div className="flex items-start gap-3">
        <IconTile icon={Search} tone="var(--brand)" />
        <div className="min-w-0 flex-1">
          <div className="text-[12px] text-ink-muted">Embedding model</div>
          <div className="mt-0.5 font-mono text-[13px] text-ink-strong">{s.embedding || '—'}</div>
          <div className="mt-0.5 text-[12px] text-ink-muted">Set by pipeline {s.pipeline}</div>
        </div>
      </div>
    </section>
  );
}
