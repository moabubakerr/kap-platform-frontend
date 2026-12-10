/**
 * Panels of a live agent's Overview and Configuration tabs: what the agent is
 * and uses, its latest questions as a feed, and its configuration as blocks
 * (identity, instructions and model, limits, knowledge, tools) instead of rows.
 */
import * as React from 'react';
import type { LucideIcon } from 'lucide-react';
import { Bot, CheckCircle2, CircleDashed, Cpu, Database, FileText, Gauge, MessageSquare, Pencil, Search, Shapes, Workflow as WorkflowIcon, Wrench, XCircle, Zap } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export interface Btn {
  l: string;
  f: () => void;
}
const Act = ({ b, v = 'quiet' }: { b?: Btn; v?: 'quiet' | 'outline' }) =>
  b ? (
    <Button size="xs" variant={v} onClick={b.f}>
      {b.l}
    </Button>
  ) : null;

const Tile = ({ icon: I, tone = 'var(--brand)' }: { icon: LucideIcon; tone?: string }) => (
  <span aria-hidden className="grid h-9 w-9 flex-none place-items-center rounded-lg" style={{ background: `color-mix(in srgb, ${tone} 13%, transparent)`, color: tone }}>
    <I size={17} strokeWidth={1.75} />
  </span>
);

const Chip = ({ children, onClick, mono }: { children: React.ReactNode; onClick?: () => void; mono?: boolean }) =>
  onClick ? (
    <button type="button" onClick={onClick} className={cn('rounded-full bg-brand-tint px-2.5 py-0.5 text-[12px] font-medium text-brand hover:underline', mono && 'font-mono')}>
      {children}
    </button>
  ) : (
    <span className={cn('rounded-full bg-surface-sunken px-2.5 py-0.5 text-[12px] text-ink-body', mono && 'font-mono')}>{children}</span>
  );

// ================================================================ overview
export interface OverviewProps {
  kind: string;
  assistant: boolean;
  model: string;
  collections: string[];
  tools: string[];
  /** business entities the agent works with: entity types extracted by its collections, and its entity tools */
  entities: { types: { type: string; collections: string[] }[]; tools: string[] };
  workflows: { n: string; open: () => void }[];
  changed: string;
  openCollection: (n: string) => void;
  edit?: Btn;
  questions: { id: string; q: string; st: 'ok' | 'bad' | 'busy'; err?: string; when: string; took: string; open: () => void }[];
  all: Btn;
  tryIt?: Btn;
}

function SetupRow({ icon, tone, label, children }: { icon: LucideIcon; tone?: string; label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3 py-3">
      <Tile icon={icon} tone={tone} />
      <div className="min-w-0 flex-1">
        <div className="text-[12px] text-ink-muted">{label}</div>
        <div className="mt-0.5 text-[13.5px] text-ink-strong">{children}</div>
      </div>
    </div>
  );
}

export function AgentOverview(p: OverviewProps) {
  const [more, setMore] = React.useState(false);
  const tools = more ? p.tools : p.tools.slice(0, 6);
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      {/* what it is and what it uses */}
      <section className="card rounded-xl p-5">
        <div className="flex items-center justify-between">
          <h3 className="m-0 text-[15px] font-semibold text-ink-strong">Setup</h3>
          <Act b={p.edit} />
        </div>
        <div className="mt-1 divide-y divide-line-subtle">
          <SetupRow icon={p.assistant ? Bot : Zap} label="Kind">
            {p.kind}
          </SetupRow>
          <SetupRow icon={Cpu} tone="var(--info)" label="Model">
            <span className="font-mono text-[13px]">{p.model}</span>
          </SetupRow>
          <SetupRow icon={Database} tone="var(--success)" label="Knowledge">
            {p.collections.length ? (
              <div className="flex flex-wrap gap-1.5">
                {p.collections.map((n) => (
                  <Chip key={n} onClick={() => p.openCollection(n)}>
                    {n}
                  </Chip>
                ))}
              </div>
            ) : (
              <span className="text-ink-muted">No collections</span>
            )}
          </SetupRow>
          <SetupRow icon={Wrench} tone="var(--warning)" label={`Tools · ${p.tools.length}`}>
            {p.tools.length ? (
              <div className="flex flex-wrap gap-1.5">
                {tools.map((n) => (
                  <Chip key={n} mono>
                    {n}
                  </Chip>
                ))}
                {p.tools.length > 6 && (
                  <button type="button" onClick={() => setMore(!more)} className="px-1 text-[12px] font-medium text-brand hover:underline">
                    {more ? 'Show less' : `+${p.tools.length - 6} more`}
                  </button>
                )}
              </div>
            ) : (
              <span className="text-ink-muted">None</span>
            )}
          </SetupRow>
          <SetupRow icon={Shapes} tone="var(--warning)" label="Business entities">
            {p.entities.types.length || p.entities.tools.length ? (
              <div className="flex flex-col gap-1.5">
                {p.entities.types.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {p.entities.types.map((e) => (
                      <Chip key={e.type} onClick={() => p.openCollection(e.collections[0])}>
                        {e.type}
                      </Chip>
                    ))}
                    <span className="text-[12px] text-ink-muted">extracted from {p.entities.types.flatMap((e) => e.collections).filter((c, i, a) => a.indexOf(c) === i).join(', ')}</span>
                  </div>
                )}
                <div className="text-[12px] text-ink-muted">
                  {p.entities.tools.length ? `Entity tools: ${p.entities.tools.join(', ')}` : p.entities.types.length ? 'No entity tools: the agent sees entities through search only. Add entity_get or related_entities under Tools to look them up.' : ''}
                  {p.entities.tools.length > 0 && !p.entities.types.length && ' · none of its collections extracts entities'}
                </div>
              </div>
            ) : (
              <span className="text-ink-muted">None · no collection of this agent extracts entities</span>
            )}
          </SetupRow>
          {p.workflows.length > 0 && (
            <SetupRow icon={WorkflowIcon} tone="var(--neutral-500)" label="Used in workflows">
              <div className="flex flex-wrap gap-1.5">
                {p.workflows.map((w) => (
                  <Chip key={w.n} onClick={w.open}>
                    {w.n}
                  </Chip>
                ))}
              </div>
            </SetupRow>
          )}
        </div>
        <div className="mt-2 border-t border-line-subtle pt-3 text-[12px] text-ink-muted">Last changed {p.changed}</div>
      </section>

      {/* the latest questions, as a feed */}
      <QuestionFeed title="Latest questions" questions={p.questions} head={<Act b={p.all} />} tryIt={p.tryIt} />
    </div>
  );
}

export type FeedQ = OverviewProps['questions'][number];

/**
 * Questions the agent was asked, newest first: result mark, question, error,
 * when and how long. With `filter`, a search box and All / Answered / Failed.
 */
export function QuestionFeed({ title, questions, head, tryIt, filter }: { title?: string; questions: FeedQ[]; head?: React.ReactNode; tryIt?: Btn; filter?: boolean }) {
  const [show, setShow] = React.useState<'all' | 'ok' | 'bad'>('all');
  const [q, setQ] = React.useState('');
  const n = { all: questions.length, ok: questions.filter((x) => x.st === 'ok').length, bad: questions.filter((x) => x.st === 'bad').length };
  const vis = questions.filter((x) => (show === 'all' || x.st === show) && (!q || x.q.toLowerCase().includes(q.toLowerCase())));
  return (
    <section className="card flex flex-col rounded-xl">
      {(title || head) && (
        <div className="flex items-center justify-between gap-3 px-5 pb-2 pt-5">
          {title && <h3 className="m-0 text-[15px] font-semibold text-ink-strong">{title}</h3>}
          <div className="flex items-center gap-2">{head}</div>
        </div>
      )}
      {filter && questions.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 px-5 pb-3 pt-1">
          <div className="flex gap-1 rounded-lg bg-surface-sunken p-1">
            {([['all', 'All'], ['ok', 'Answered'], ['bad', 'Failed']] as const).map(([k, l]) => (
              <button key={k} type="button" aria-pressed={show === k} onClick={() => setShow(k)} className={cn('rounded-md px-3 py-1 text-[12.5px] font-medium transition-colors', show === k ? 'bg-surface text-ink-strong shadow-sm' : 'text-ink-muted hover:text-ink-strong')}>
                {l} <span className="tabular-nums text-ink-subtle">{n[k]}</span>
              </button>
            ))}
          </div>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search questions" aria-label="Search questions" className="h-8 min-w-[180px] flex-1 rounded-lg border border-line bg-surface px-3 text-[13px] outline-none focus-visible:shadow-focus" />
        </div>
      )}
      {vis.length ? (
        <ul className="m-0 list-none p-0">
          {vis.map((x) => (
            <li key={x.id}>
              <button type="button" onClick={x.open} className="flex w-full items-start gap-3 border-t border-line-subtle px-5 py-3 text-left transition-colors hover:bg-surface-hover">
                <span className="mt-0.5">
                  {x.st === 'ok' ? <CheckCircle2 size={16} className="text-success" /> : x.st === 'bad' ? <XCircle size={16} className="text-danger-fg" /> : <CircleDashed size={16} className="text-ink-subtle" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 text-[13.5px] text-ink-strong">{x.q}</span>
                  {x.err && <span className="mt-0.5 block text-[12px] text-danger-fg">{x.err}</span>}
                </span>
                <span className="flex flex-none flex-col items-end text-[11.5px] text-ink-muted">
                  <span>{x.when}</span>
                  <span className="tabular-nums">{x.took}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : questions.length ? (
        <div className="border-t border-line-subtle px-5 py-8 text-center text-[13px] text-ink-muted">Nothing matches.</div>
      ) : (
        <div className="flex flex-col items-center gap-3 px-5 py-10 text-center text-[13px] text-ink-muted">
          <MessageSquare size={22} className="text-ink-subtle" />
          No questions yet.
          <Act b={tryIt} v="outline" />
        </div>
      )}
    </section>
  );
}

// ================================================================ configuration
export function IdentityCard({ name, purpose, kind, assistant, rename, editPurpose }: { name: string; purpose: string; kind: string; assistant: boolean; rename?: Btn; editPurpose?: Btn }) {
  return (
    <div className="card flex items-start gap-4 rounded-xl p-5">
      <span aria-hidden className="grid h-14 w-14 flex-none place-items-center rounded-2xl text-white shadow-sm" style={{ background: 'linear-gradient(135deg, var(--brand), color-mix(in srgb, var(--brand) 65%, #000))' }}>
        {assistant ? <Bot size={26} strokeWidth={1.75} /> : <Zap size={26} strokeWidth={1.75} />}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-[17px] font-semibold text-ink-strong">{name}</span>
          <span className="rounded-full border border-line-subtle px-2 py-px text-[11.5px] text-ink-muted">{kind}</span>
          {rename && (
            <button type="button" onClick={rename.f} aria-label={rename.l} title={rename.l} className="rounded p-1 text-ink-muted hover:bg-surface-hover hover:text-ink-strong">
              <Pencil size={13} />
            </button>
          )}
        </div>
        <div className="mt-1.5 flex items-start gap-2">
          {purpose ? <p className="m-0 text-[13.5px] leading-relaxed text-ink-body">{purpose}</p> : <p className="m-0 text-[13.5px] italic text-ink-subtle">No purpose written yet.</p>}
          {editPurpose && (
            <button type="button" onClick={editPurpose.f} className="flex-none text-[12.5px] font-medium text-brand hover:underline">
              {purpose ? 'Edit' : 'Add'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export interface BlockItem {
  icon: 'instructions' | 'model' | 'search' | 'knowledge';
  label: string;
  value: string;
  ok?: boolean;
  hint?: string;
  /** clickable chips under the value (e.g. the collections) */
  chips?: { n: string; open: () => void; ok?: boolean | null }[];
  act?: Btn;
}
const BLOCK_ICON = { instructions: FileText, model: Cpu, search: Search, knowledge: Database } as const;
const BLOCK_TONE = { instructions: 'var(--brand)', model: 'var(--info)', search: 'var(--brand)', knowledge: 'var(--success)' } as const;

export function Blocks({ items }: { items: BlockItem[] }) {
  return (
    <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fill,minmax(260px,1fr))' }}>
      {items.map((b) => (
        <div key={b.label} className="card flex flex-col gap-3 p-5">
          <div className="flex items-start gap-3">
            <Tile icon={BLOCK_ICON[b.icon]} tone={BLOCK_TONE[b.icon]} />
            <div className="min-w-0 flex-1">
              <div className="text-[12px] text-ink-muted">{b.label}</div>
              <div className="mt-0.5 flex items-center gap-1.5 text-[14px] font-semibold text-ink-strong">
                {b.ok != null && (b.ok ? <CheckCircle2 size={14} className="text-success" /> : <CircleDashed size={14} className="text-warning-fg" />)}
                <span className={cn('ellipsis', b.icon === 'model' && 'font-mono text-[13.5px]')}>{b.value}</span>
              </div>
              {b.hint && <div className="mt-1 text-[12px] text-ink-muted">{b.hint}</div>}
              {b.chips && b.chips.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {b.chips.map((ch) => (
                    <button key={ch.n} type="button" onClick={ch.open} title={ch.ok === false ? 'Not ready for search' : undefined} className="inline-flex items-center gap-1 rounded-full bg-brand-tint px-2.5 py-0.5 text-[12px] font-medium text-brand hover:underline">
                      {ch.ok === true && <CheckCircle2 size={11} className="text-success" />}
                      {ch.ok === false && <CircleDashed size={11} className="text-warning-fg" />}
                      {ch.n}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
          {b.act && (
            <div className="mt-auto">
              <Button size="xs" variant="outline" onClick={b.act.f}>
                {b.act.l}
              </Button>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

export function LimitsGrid({ items }: { items: { l: string; v: string | null }[] }) {
  const set = items.filter((x) => x.v != null);
  return (
    <div className="card p-5">
      <div className="mb-3 flex items-center gap-2 text-[13px] text-ink-muted">
        <Gauge size={15} />
        {set.length ? `${set.length} of ${items.length} limits changed; the rest use KAP’s defaults.` : 'Every limit uses KAP’s defaults.'}
      </div>
      <div className="grid gap-2" style={{ gridTemplateColumns: 'repeat(auto-fill,minmax(200px,1fr))' }}>
        {items.map((x) => (
          <div key={x.l} className={cn('flex flex-col rounded-lg px-3 py-2', x.v != null ? 'bg-brand-tint' : 'bg-surface-sunken')}>
            <span className="text-[11.5px] text-ink-muted">{x.l}</span>
            <span className={cn('text-[14px] font-semibold tabular-nums', x.v != null ? 'text-brand' : 'text-ink-subtle')}>{x.v ?? 'Default'}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function CollectionCards({ items, empty }: { items: { n: string; kind: string; ready: boolean | null; why?: string; open: () => void }[]; empty: string }) {
  if (!items.length) return <div className="card rounded-xl p-6 text-center text-[13px] text-ink-muted">{empty}</div>;
  return (
    <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill,minmax(260px,1fr))' }}>
      {items.map((x) => (
        <button key={x.n} type="button" onClick={x.open} className="card flex items-start gap-3 rounded-xl p-4 text-left transition-all hover:-translate-y-0.5 hover:shadow-[0_8px_24px_-12px_rgba(0,0,0,.25)]">
          <Tile icon={Database} tone="var(--success)" />
          <span className="min-w-0 flex-1">
            <span className="ellipsis block text-[14px] font-semibold text-ink-strong">{x.n}</span>
            <span className="block text-[12px] text-ink-muted">{x.kind}</span>
            {x.ready != null && (
              <span className={cn('mt-1.5 inline-flex items-center gap-1 text-[12px] font-medium', x.ready ? 'text-success-fg' : 'text-warning-fg')}>
                {x.ready ? <CheckCircle2 size={12} /> : <CircleDashed size={12} />}
                {x.ready ? 'Ready for search' : 'Not ready for search'}
              </span>
            )}
            {x.why && <span className="mt-0.5 block text-[11.5px] text-ink-muted">{x.why}</span>}
          </span>
        </button>
      ))}
    </div>
  );
}

export function ToolChips({ tools, empty }: { tools: string[]; empty: string }) {
  if (!tools.length) return <div className="card p-5 text-center text-[13px] text-ink-muted">{empty}</div>;
  return (
    <div className="card flex flex-wrap gap-2 p-5">
      {tools.map((t) => (
        <span key={t} className="inline-flex items-center gap-1.5 rounded-lg border border-line-subtle bg-surface-sunken px-2.5 py-1.5 font-mono text-[12.5px] text-ink-strong">
          <Wrench size={13} className="text-warning-fg" />
          {t}
        </span>
      ))}
    </div>
  );
}
