/**
 * System prompt builder: drag blocks (role, task, rules, format, example, free
 * text) and policies from the Policy Library onto the prompt, reorder them by
 * dragging, start from a sample template, and reopen a saved version. The
 * composed text is what KAP receives.
 */
import * as React from 'react';
import { ArrowDown, ArrowUp, BookOpen, Check, GripVertical, History, LayoutTemplate, Plus, ScrollText, Search, Undo2, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { activePolicies, policyStore } from '@/v35/data/policies';
import {
  applyTemplate, block, blocksOf, compose, fromEdited, KIND_L, PALETTE, policyBlock, promptVersionStore, setBlocks, TEMPLATES, versionsOf,
  type BlockKind, type PromptBlock,
} from './promptBlocks';

export interface PromptBuilderProps {
  /** form key of the prompt text (blocks are kept beside it) */
  k: string;
  v: Record<string, any>;
  set: (k: string, val: unknown) => void;
  tenant: string;
  /** agent name, for its saved versions ('' while creating) */
  agent: string;
  /** use the page height (Instructions page) instead of a dialog-sized editor */
  tall?: boolean;
}

type Drag = { src: 'palette'; kind: BlockKind } | { src: 'policy'; id: string } | { src: 'canvas'; index: number };

const KIND_TONE: Record<BlockKind, string> = {
  role: 'bg-brand-tint text-brand',
  task: 'bg-info-bg text-info',
  rules: 'bg-warning-bg text-warning-fg',
  format: 'bg-surface-sunken text-ink-body',
  example: 'bg-surface-sunken text-ink-body',
  text: 'bg-surface-sunken text-ink-muted',
  policy: 'bg-success-bg text-success-fg',
  search: 'bg-info-bg text-info',
};

const areaCls = 'w-full resize-y rounded-md border border-line bg-surface px-2.5 py-2 text-[13px] leading-relaxed text-ink-strong outline-none placeholder:text-ink-subtle focus:border-brand focus:shadow-focus';
const ago = (at: number) => {
  const m = Math.round((Date.now() - at) / 60_000);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
};
const rowsFor = (t: string) => Math.min(10, Math.max(2, t.split('\n').length + 1));

export function PromptBuilder({ k, v, set, tenant, agent, tall }: PromptBuilderProps) {
  const maxH = tall ? 'max-h-[calc(100vh-330px)] min-h-[320px]' : 'max-h-[460px]';
  const pd = policyStore.use();
  const vd = promptVersionStore.use();
  const blocks = blocksOf(v, k);
  const policies = activePolicies(tenant, pd);
  const versions = agent ? versionsOf(tenant, agent, vd) : [];
  const [drag, setDrag] = React.useState<Drag | null>(null);
  const [over, setOver] = React.useState<number | null>(null);
  const [undo, setUndo] = React.useState<{ label: string; blocks: PromptBlock[] } | null>(null);
  const [preview, setPreview] = React.useState(false);

  const put = (next: PromptBlock[]) => setBlocks(set, k, next);
  const replaceAll = (next: PromptBlock[], label: string) => {
    if (blocks.length) setUndo({ label, blocks });
    put(next);
  };
  const insert = (b: PromptBlock, at = blocks.length) => put([...blocks.slice(0, at), b, ...blocks.slice(at)]);
  const move = (from: number, to: number) => {
    if (from === to || from + 1 === to) return;
    const next = blocks.slice();
    const [b] = next.splice(from, 1);
    next.splice(to > from ? to - 1 : to, 0, b);
    put(next);
  };
  const update = (i: number, text: string) => put(blocks.map((b, j) => (j === i ? { ...b, text } : b)));
  const remove = (i: number) => put(blocks.filter((_, j) => j !== i));
  const used = new Set(blocks.filter((b) => b.kind === 'policy').map((b) => b.policy));
  const policyName = (id?: string) => pd[tenant]?.find((p) => p.id === id);

  const newBlock = (d: Drag): PromptBlock | null => {
    if (d.src === 'palette') return block(d.kind, PALETTE.find((p) => p.kind === d.kind)?.text ?? '');
    if (d.src === 'policy') {
      const p = policies.find((x) => x.id === d.id);
      return p && !used.has(p.id) ? policyBlock(p) : null;
    }
    return null;
  };
  const dropAt = (at: number) => {
    if (!drag) return;
    if (drag.src === 'canvas') move(drag.index, at);
    else {
      const b = newBlock(drag);
      if (b) insert(b, at);
    }
    setDrag(null);
    setOver(null);
  };
  const startDrag = (e: React.DragEvent, d: Drag) => {
    e.dataTransfer.effectAllowed = d.src === 'canvas' ? 'move' : 'copy';
    e.dataTransfer.setData('text/plain', d.src); // Firefox needs data to start a drag
    setDrag(d);
  };
  const endDrag = () => {
    setDrag(null);
    setOver(null);
  };
  /** drop before or after card i, by the pointer's half */
  const overCard = (e: React.DragEvent, i: number) => {
    if (!drag) return;
    e.preventDefault();
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    setOver(e.clientY < r.top + r.height / 2 ? i : i + 1);
  };

  const text = compose(blocks);
  const chars = text.length;

  return (
    <div className="flex flex-col gap-3">
      {/* templates and versions */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-[.06em] text-ink-muted">
          <LayoutTemplate size={13} /> Start from a template
        </span>
        {TEMPLATES.map((t) => (
          <button
            key={t.id}
            type="button"
            title={t.sub}
            onClick={() => replaceAll(applyTemplate(t, tenant), `Template ${t.name} applied`)}
            className="inline-flex h-7 items-center rounded-full border border-line bg-surface px-3 text-[12.5px] text-ink-body transition-colors hover:border-brand hover:text-brand focus-visible:shadow-focus focus-visible:outline-none"
          >
            {t.name}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-md border border-line-subtle bg-surface-sunken px-3 py-2">
        <History size={14} className="text-ink-muted" />
        <span className="text-[12.5px] font-semibold text-ink-strong">Version</span>
        {versions.length ? (
          <select
            aria-label="Open a saved version"
            value=""
            onChange={(e) => {
              const ver = versions.find((x) => String(x.n) === e.target.value);
              if (ver) replaceAll(structuredClone(ver.blocks), `Version ${ver.n} opened`);
            }}
            className="h-7 cursor-pointer rounded-md border border-line bg-surface px-2 text-[12.5px] text-ink-strong outline-none focus:border-brand"
          >
            <option value="">Draft · next is v{versions[0].n + 1}</option>
            {versions.map((x) => (
              <option key={x.n} value={x.n}>
                Open v{x.n} · {new Date(x.at).toLocaleString()} · {x.by}{x.note ? ` · ${x.note}` : ''}
              </option>
            ))}
          </select>
        ) : (
          <span className="text-[12.5px] text-ink-muted">{agent ? 'No saved version in this browser yet. Saving creates v1.' : 'Creating the agent saves v1.'}</span>
        )}
        {versions[0] && (
          <span className="text-[12px] text-ink-muted">
            Latest v{versions[0].n}, {ago(versions[0].at)}
          </span>
        )}
        <input
          aria-label="What changed in this version"
          value={v[`${k}Note`] ?? ''}
          onChange={(e) => set(`${k}Note`, e.target.value)}
          placeholder="What changed (optional)"
          className="ml-auto h-7 min-w-[200px] flex-1 rounded-md border border-line bg-surface px-2 text-[12.5px] text-ink-strong outline-none placeholder:text-ink-subtle focus:border-brand sm:max-w-[280px]"
        />
      </div>

      {undo && (
        <div className="flex items-center gap-2 rounded-md bg-info-bg px-3 py-1.5 text-[12.5px] text-info">
          <span>{undo.label}.</span>
          <button type="button" onClick={() => { put(undo.blocks); setUndo(null); }} className="inline-flex items-center gap-1 font-semibold hover:underline">
            <Undo2 size={12} /> Undo
          </button>
          <button type="button" aria-label="Dismiss" onClick={() => setUndo(null)} className="ml-auto opacity-70 hover:opacity-100">
            <X size={13} />
          </button>
        </div>
      )}

      <div className="grid gap-3" style={{ gridTemplateColumns: 'minmax(190px,230px) minmax(0,1fr)' }}>
        {/* palette */}
        <aside className={cn('flex flex-col gap-3 overflow-auto rounded-md border border-line-subtle bg-surface-sunken p-2.5', maxH)} aria-label="Blocks to add">
          <div>
            <div className="mb-1.5 px-0.5 text-[11.5px] font-semibold uppercase tracking-[.06em] text-ink-muted">Blocks</div>
            <div className="flex flex-col gap-1">
              {PALETTE.map((p) => (
                <div
                  key={p.kind}
                  draggable
                  onDragStart={(e) => startDrag(e, { src: 'palette', kind: p.kind })}
                  onDragEnd={endDrag}
                  className="group flex cursor-grab items-center gap-2 rounded-md border border-line-subtle bg-surface px-2 py-1.5 active:cursor-grabbing"
                >
                  <GripVertical size={13} className="flex-none text-ink-subtle" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[12.5px] font-medium text-ink-strong">{KIND_L[p.kind]}</span>
                    <span className="block truncate text-[11.5px] text-ink-muted">{p.hint}</span>
                  </span>
                  <button type="button" aria-label={`Add ${KIND_L[p.kind]}`} onClick={() => insert(block(p.kind, p.text))} className="rounded p-0.5 text-ink-muted hover:bg-surface-hover hover:text-brand">
                    <Plus size={14} />
                  </button>
                </div>
              ))}
            </div>
          </div>
          <div>
            <div className="mb-1.5 flex items-center gap-1 px-0.5 text-[11.5px] font-semibold uppercase tracking-[.06em] text-ink-muted">
              <ScrollText size={12} /> Policy Library
            </div>
            {policies.length ? (
              <div className="flex flex-col gap-1">
                {policies.map((p) => {
                  const on = used.has(p.id);
                  return (
                    <div
                      key={p.id}
                      draggable={!on}
                      onDragStart={(e) => startDrag(e, { src: 'policy', id: p.id })}
                      onDragEnd={endDrag}
                      title={p.text}
                      className={cn('flex items-center gap-2 rounded-md border px-2 py-1.5', on ? 'border-transparent bg-transparent opacity-60' : 'cursor-grab border-line-subtle bg-surface active:cursor-grabbing')}
                    >
                      {on ? <Check size={13} className="flex-none text-success-fg" /> : <GripVertical size={13} className="flex-none text-ink-subtle" />}
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[12.5px] font-medium text-ink-strong">{p.name}</span>
                        <span className="block text-[11.5px] text-ink-muted">{p.category}</span>
                      </span>
                      {!on && (
                        <button type="button" aria-label={`Add policy ${p.name}`} onClick={() => insert(policyBlock(p))} className="rounded p-0.5 text-ink-muted hover:bg-surface-hover hover:text-brand">
                          <Plus size={14} />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="px-0.5 text-[12px] text-ink-muted">No active policies in this tenant. Add them under AI Governance · Policy Library.</div>
            )}
          </div>
        </aside>

        {/* canvas */}
        <div
          className={cn('flex min-h-[220px] flex-col overflow-auto rounded-md border-2 border-dashed p-2 transition-colors', maxH, drag ? 'border-brand bg-brand-tint/30' : 'border-line-subtle')}
          onDragOver={(e) => {
            if (!drag) return;
            e.preventDefault();
            if (!blocks.length) setOver(0);
          }}
          onDrop={(e) => {
            e.preventDefault();
            dropAt(over ?? blocks.length);
          }}
          aria-label="Prompt blocks"
        >
          {!blocks.length && (
            <div className="m-auto flex max-w-[340px] flex-col items-center gap-2 py-8 text-center text-[13px] text-ink-muted">
              <BookOpen size={22} className="text-ink-subtle" />
              Drag blocks and policies here, or start from a template above.
            </div>
          )}
          {blocks.map((b, i) => {
            const pol = b.kind === 'policy' ? policyName(b.policy) : undefined;
            const locked = b.kind === 'policy' || b.kind === 'search';
            return (
              <React.Fragment key={b.id}>
                <DropLine on={over === i && !!drag} />
                <div
                  onDragOver={(e) => overCard(e, i)}
                  className={cn('rounded-md border bg-surface transition-opacity', drag?.src === 'canvas' && drag.index === i ? 'border-brand opacity-50' : 'border-line-subtle')}
                >
                  <div className="flex items-center gap-2 border-b border-line-subtle px-2 py-1.5">
                    <span
                      draggable
                      onDragStart={(e) => startDrag(e, { src: 'canvas', index: i })}
                      onDragEnd={endDrag}
                      title="Drag to reorder"
                      className="cursor-grab rounded p-0.5 text-ink-subtle hover:bg-surface-hover active:cursor-grabbing"
                    >
                      <GripVertical size={14} />
                    </span>
                    <span className={cn('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11.5px] font-semibold', KIND_TONE[b.kind])}>
                      {b.kind === 'search' && <Search size={11} />}
                      {b.kind === 'policy' && <ScrollText size={11} />}
                      {KIND_L[b.kind]}
                    </span>
                    {b.kind === 'policy' && (
                      <span className="truncate text-[12.5px] font-medium text-ink-strong">
                        {pol ? `${pol.name} · ${pol.category}` : 'Removed from the library'}
                      </span>
                    )}
                    {b.kind === 'search' && <span className="truncate text-[12px] text-ink-muted">Written by "Insert search instructions"</span>}
                    <span className="ml-auto flex items-center gap-0.5">
                      <IconBtn label="Move up" off={i === 0} onClick={() => move(i, i - 1)}>
                        <ArrowUp size={13} />
                      </IconBtn>
                      <IconBtn label="Move down" off={i === blocks.length - 1} onClick={() => move(i, i + 2)}>
                        <ArrowDown size={13} />
                      </IconBtn>
                      <IconBtn label="Remove block" onClick={() => remove(i)} danger>
                        <X size={13} />
                      </IconBtn>
                    </span>
                  </div>
                  <div className="p-2">
                    {locked ? (
                      <div className="whitespace-pre-wrap px-0.5 text-[13px] leading-relaxed text-ink-body">{b.text}</div>
                    ) : (
                      <textarea aria-label={KIND_L[b.kind]} value={b.text} rows={rowsFor(b.text)} onChange={(e) => update(i, e.target.value)} placeholder="Write this part of the prompt" className={areaCls} />
                    )}
                  </div>
                </div>
              </React.Fragment>
            );
          })}
          {blocks.length > 0 && <DropLine on={over === blocks.length && !!drag} />}
        </div>
      </div>

      <div className="flex items-center gap-3 text-[12px] text-ink-muted">
        <span>
          {blocks.length} {blocks.length === 1 ? 'block' : 'blocks'} · {chars.toLocaleString()} characters
        </span>
        <button type="button" onClick={() => setPreview((p) => !p)} className="font-medium text-brand hover:underline">
          {preview ? 'Hide the prompt text' : 'Show and edit the prompt text'}
        </button>
      </div>
      {preview && <TextEditor text={text} apply={(t) => put(fromEdited(t, blocks))} />}
    </div>
  );
}

/**
 * The composed prompt as editable text. Changes are applied to the blocks on
 * "Apply": unchanged blocks keep their kind; edited and new text become blocks.
 */
function TextEditor({ text, apply }: { text: string; apply: (t: string) => void }) {
  const [draft, setDraft] = React.useState(text);
  const [base, setBase] = React.useState(text);
  // follow block edits while the text is not being edited
  if (text !== base && draft === base) {
    setBase(text);
    setDraft(text);
  }
  const dirty = draft !== base;
  return (
    <div className="flex flex-col gap-2">
      <textarea
        aria-label="Prompt text"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        rows={Math.min(18, Math.max(6, draft.split('\n').length + 1))}
        className="w-full resize-y rounded-md border border-line bg-surface px-3 py-2.5 font-mono text-[12.5px] leading-relaxed text-ink-strong outline-none focus:border-brand focus:shadow-focus"
      />
      {dirty && (
        <div className="flex items-center gap-2">
          <span className="text-[12px] text-ink-muted">Edited text: apply it to update the blocks.</span>
          <button type="button" onClick={() => { apply(draft); setBase(draft); }} className="ml-auto inline-flex h-7 items-center rounded-md bg-brand px-3 text-[12.5px] font-medium text-white hover:opacity-90">
            Apply changes
          </button>
          <button type="button" onClick={() => setDraft(base)} className="inline-flex h-7 items-center rounded-md border border-line px-3 text-[12.5px] text-ink-body hover:bg-surface-hover">
            Discard
          </button>
        </div>
      )}
    </div>
  );
}

function DropLine({ on }: { on: boolean }) {
  return <div aria-hidden className={cn('mx-1 rounded-full transition-all', on ? 'my-1 h-1 bg-brand' : 'my-0.5 h-0.5 bg-transparent')} />;
}

function IconBtn({ label, onClick, off, danger, children }: { label: string; onClick: () => void; off?: boolean; danger?: boolean; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} disabled={off} onClick={onClick} className={cn('rounded p-1 text-ink-muted hover:bg-surface-hover disabled:opacity-30 disabled:hover:bg-transparent', danger ? 'hover:text-danger-fg' : 'hover:text-ink-strong')}>
      {children}
    </button>
  );
}
