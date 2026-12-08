/**
 * Shared v35 dialogs: form (optionally a multi-step wizard), confirm, and
 * show-once secret. Port of the prototype's iamF / iamCf / iamSecret.
 *
 *   const d = useDialogs();
 *   d.form('Create group', [{ k: 'n', type: 'text', label: 'Name' }], 'Create', (v) => v.n ? '' : 'Enter a name.');
 *   d.wizard({ title, steps, finishL, fields: (step, v, set) => [...], validate: (step, v) => '', finish: (v) => '' });
 *   d.confirm('Delete group', 'This cannot be undone.', [], 'Delete', () => ...);
 *   d.info('Role in use', 'Remove it from these groups first.', items);   // blocked: no action button
 *   d.secret('Credential for etl-nightly', 'kap_live_…');
 *
 * A save/finish function returns an error message ('' = success, dialog closes).
 * It may be async (live tenants call KAP): the button shows progress meanwhile.
 * A confirm fn may also be async and return an error message, shown in the dialog.
 */
import * as React from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Check, Copy, Download, FileText, Plus, UploadCloud, X } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { friendlyError, isDestructive } from '@/lib/friendlyError';
import { Diagram } from './Diagram';
import type { DiagramSpec } from './types';

/** Error box: plain-language message, announced to screen readers, scrolled into view. */
function ErrorBox({ err }: { err: string }) {
  const ref = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    ref.current?.scrollIntoView({ block: 'nearest' });
  }, [err]);
  return (
    <div ref={ref} role="alert" className="whitespace-pre-line rounded-sm bg-danger-bg px-3 py-2.5 text-[13px] text-danger-fg">
      {friendlyError(err)}
    </div>
  );
}

/** Dismiss label beside a confirm action: never "Cancel" next to "Cancel run". */
const dismissL = (cta: string) => (/^cancel\b.*\brun/i.test(cta) ? 'Keep running' : /^cancel\b/i.test(cta) ? 'Go back' : 'Cancel');

export type FormValues = Record<string, any>;
/** '' = success; otherwise the error shown in the dialog */
export type SaveResult = string | Promise<string>;

export type FormField =
  | { type: 'text' | 'num'; k: string; label: string; val?: string; ph?: string; hint?: string; ro?: boolean; /** masked input (keys, passwords) */ secret?: boolean }
  /** `labels`: what the user sees for a value (e.g. PT3M → "Every 3 minutes"); the value itself is saved */
  | { type: 'select'; k: string; label: string; val?: string; opts: string[]; hint?: string; labels?: Record<string, string> }
  | { type: 'chips'; k: string; label: string; val?: string[]; opts: string[]; hint?: string }
  | { type: 'textarea'; k: string; label: string; val?: string; ph?: string; hint?: string; rows?: number }
  | { type: 'note'; label?: string; text: string; tone?: 'ok' | 'bad' | 'warn' | 'info' }
  /**
   * pick (or drop) a local text file: its name goes to `k`, its content to `into` (e.g. a textarea, so it can be
   * reviewed). `example` offers a template file to download.
   */
  | { type: 'file'; k: string; label: string; into: string; accept?: string; val?: string; hint?: string; example?: { name: string; text: string } }
  /** a list of short terms typed one by one (Enter adds one) and shown as chips; the value is one term per line */
  | { type: 'terms'; k: string; label: string; val?: string; ph?: string; hint?: string; tone?: 'ok' | 'bad' | 'neutral' }
  /** a heading that groups the fields after it */
  | { type: 'heading'; label: string; sub?: string }
  | { type: 'button'; label: string; click: () => void; hint?: string }
  | { type: 'kv'; label?: string; rows: [string, unknown][] }
  | { type: 'dgm'; label?: string; dgm: DiagramSpec }
  /** a bespoke editor (e.g. the prompt builder); `wide` widens the dialog */
  | { type: 'custom'; label?: string; wide?: boolean; render: (v: FormValues, set: (k: string, val: any) => void) => React.ReactNode };

export interface WizardSpec {
  title: string;
  steps: string[];
  finishL: string;
  initial?: FormValues;
  /** open at this step (e.g. editing starts after the type step) */
  initialStep?: number;
  fields: (step: number, v: FormValues, set: (k: string, val: any) => void) => FormField[];
  /** may correct values through `set` (e.g. defaults) before returning an error or '' */
  validate: (step: number, v: FormValues, set: (k: string, val: any) => void) => string;
  finish: (v: FormValues) => SaveResult;
  /** steps that do not apply to these values: hidden from the stepper and passed over */
  skip?: (step: number, v: FormValues) => boolean;
}

type FormState = { title: string; fields: FormField[]; saveL: string; save: (v: FormValues) => SaveResult; v: FormValues; err: string } | { wiz: WizardSpec; v: FormValues; step: number; err: string };
type ConfirmState = { title: string; body: string; items: { a: string; b?: string; c?: string }[]; cta: string; fn: () => void | Promise<void | string>; blocked?: boolean; err?: string; busy?: boolean };
type SecretState = { title: string; tok: string; sub?: string };

interface Dialogs {
  form: (title: string, fields: FormField[], saveL: string, save: (v: FormValues) => SaveResult) => void;
  wizard: (spec: WizardSpec) => void;
  confirm: (title: string, body: string, items: ConfirmState['items'], cta: string, fn: () => void | Promise<void | string>) => void;
  /** a confirm without an action: the operation is blocked and the body explains why */
  info: (title: string, body: string, items?: ConfirmState['items']) => void;
  secret: (title: string, tok: string, sub?: string) => void;
  /** success banner (the prototype's toast) */
  toast: (msg: string) => void;
}

const Ctx = React.createContext<Dialogs | null>(null);

export function useDialogs(): Dialogs {
  const d = React.useContext(Ctx);
  if (!d) throw new Error('useDialogs outside <DialogsProvider>');
  return d;
}

export function DialogsProvider({ children }: { children: React.ReactNode }) {
  const [form, setForm] = React.useState<FormState | null>(null);
  const [confirm, setConfirm] = React.useState<ConfirmState | null>(null);
  const [secret, setSecret] = React.useState<SecretState | null>(null);

  const api = React.useMemo<Dialogs>(
    () => ({
      form: (title, fields, saveL, save) =>
        setForm({ title, fields, saveL, save, err: '', v: Object.fromEntries(fields.filter((f): f is Extract<FormField, { k: string }> => 'k' in f).map((f) => [f.k, f.val ?? (f.type === 'chips' ? [] : f.type === 'select' ? (f.opts[0] ?? '') : '')])) }),
      wizard: (wiz) => setForm({ wiz, v: { ...(wiz.initial ?? {}) }, step: wiz.initialStep ?? 0, err: '' }),
      confirm: (title, body, items, cta, fn) => setConfirm({ title, body, items, cta, fn }),
      info: (title, body, items) => setConfirm({ title, body, items: items ?? [], cta: '', fn: () => {}, blocked: true }),
      secret: (title, tok, sub) => setSecret({ title, tok, sub }),
      toast: (msg) => toast.success(msg),
    }),
    [],
  );

  return (
    <Ctx.Provider value={api}>
      {children}
      {form && <FormDialog state={form} set={setForm} />}
      {confirm && (
        <Shell title={confirm.title} width={500} onClose={() => setConfirm(null)} footer={
          <>
            <Button size="sm" variant="quiet" data-autofocus={confirm.blocked || isDestructive(confirm.cta) ? '' : undefined} onClick={() => setConfirm(null)}>{confirm.blocked ? 'Close' : dismissL(confirm.cta)}</Button>
            {!confirm.blocked && (
              <Button size="sm" variant={isDestructive(confirm.cta) ? 'danger' : 'primary'} data-autofocus={isDestructive(confirm.cta) ? undefined : ''} disabled={confirm.busy} onClick={() => runConfirm(confirm, setConfirm)}>
                {confirm.busy ? 'Working…' : confirm.cta}
              </Button>
            )}
          </>
        }>
          <div className="text-[13.5px]">{confirm.body}</div>
          {confirm.err && <ErrorBox err={confirm.err} />}
          {confirm.items.length > 0 && (
            <div className="max-h-[220px] overflow-auto rounded-sm border border-line-subtle">
              {confirm.items.map((u, i) => (
                <div key={i} className="flex gap-2.5 border-b border-line-subtle px-2.5 py-1.5 text-[12.5px] last:border-b-0">
                  <span className="w-[150px] font-mono">{u.a}</span>
                  <span className="w-[120px] text-ink-muted">{u.b}</span>
                  <span className="text-ink-muted">{u.c}</span>
                </div>
              ))}
            </div>
          )}
        </Shell>
      )}
      {secret && (
        <Shell title={secret.title} width={520} onClose={() => setSecret(null)} footer={<Button size="sm" onClick={() => setSecret(null)}>Done</Button>}>
          <div className="flex items-start gap-2 rounded-sm bg-surface-sunken px-3 py-2.5 font-mono text-[13px] [overflow-wrap:anywhere]">
            <span className="flex-1">{secret.tok}</span>
            <button type="button" aria-label="Copy" onClick={() => { void navigator.clipboard?.writeText(secret.tok); toast.success('Copied'); }} className="text-ink-muted hover:text-brand">
              <Copy size={14} />
            </button>
          </div>
          <div className="text-warning-fg">Copy it now. It won’t be shown again.</div>
          {secret.sub && <div className="text-[12.5px] text-ink-muted">{secret.sub}</div>}
        </Shell>
      )}
    </Ctx.Provider>
  );
}

/** Run a confirm action; async actions keep the dialog open until done and show their error. */
function runConfirm(c: ConfirmState, set: React.Dispatch<React.SetStateAction<ConfirmState | null>>) {
  const r = c.fn();
  if (!(r instanceof Promise)) return set((s) => (s === c ? null : s));
  const busy = { ...c, busy: true, err: '' };
  set(busy);
  r.then(
    (e) => set((s) => (s === busy ? (e ? { ...busy, busy: false, err: e } : null) : s)),
    (e) => set((s) => (s === busy ? { ...busy, busy: false, err: e instanceof Error ? e.message : String(e) } : s)),
  );
}

/**
 * Dialog frame. Focus starts in the first field (or the button marked data-autofocus),
 * not on the close icon. With `onSubmit`, Enter in a field submits.
 */
function Shell({ title, sub, width, onClose, footer, children, onSubmit }: { title: string; sub?: string; width: number; onClose: () => void; footer: React.ReactNode; children: React.ReactNode; onSubmit?: () => void }) {
  const body = (
    <>
      <div className="flex flex-1 flex-col gap-5 overflow-auto px-6 py-5">{children}</div>
      <div className="flex items-center justify-end gap-2 border-t border-line-subtle bg-surface-sunken px-6 py-3.5">{footer}</div>
    </>
  );
  return (
    <Dialog.Root open onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[90] bg-[rgba(31,26,28,.45)] backdrop-blur-[2px]" />
        <Dialog.Content
          aria-describedby={undefined}
          onOpenAutoFocus={(e) => {
            const root = e.currentTarget as HTMLElement;
            const el = root.querySelector<HTMLElement>('[data-autofocus]') ?? root.querySelector<HTMLElement>('input:not([disabled]):not([type=file]), select:not([disabled]), textarea:not([disabled])');
            if (el) {
              e.preventDefault();
              el.focus();
            }
          }}
          className="fixed left-1/2 top-1/2 z-[91] flex max-h-[calc(100vh-64px)] max-w-[calc(100vw-32px)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-line-subtle bg-surface shadow-2xl outline-none"
          style={{ width }}
        >
          <div className="flex items-start justify-between gap-3 border-b border-line-subtle px-6 pb-4 pt-5">
            <div className="min-w-0">
              <Dialog.Title className="text-[18px] font-semibold leading-tight text-ink-strong">{title}</Dialog.Title>
              {sub && <div className="mt-1 text-[12.5px] text-ink-muted">{sub}</div>}
            </div>
            <button type="button" aria-label="Close" onClick={onClose} className="-mr-1 flex rounded-md p-1.5 text-ink-muted hover:bg-surface-hover hover:text-ink-strong">
              <X size={18} />
            </button>
          </div>
          {onSubmit ? (
            <form
              className="flex min-h-0 flex-1 flex-col"
              onSubmit={(e) => {
                e.preventDefault();
                onSubmit();
              }}
            >
              {body}
            </form>
          ) : (
            body
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

const inputCls = 'h-10 w-full rounded-md border border-line bg-surface px-3 text-[14px] text-ink-strong outline-none transition-colors placeholder:text-ink-subtle hover:border-[var(--border-strong)] focus:border-brand focus:shadow-focus disabled:bg-surface-sunken disabled:text-ink-muted';
const areaCls = 'resize-y rounded-md border border-line bg-surface px-3 py-2.5 text-[14px] leading-relaxed text-ink-strong outline-none transition-colors placeholder:text-ink-subtle hover:border-[var(--border-strong)] focus:border-brand focus:shadow-focus';

/** Field label; "(optional)" in a label is shown as a quiet tag. */
function FieldLabel({ text }: { text: string }) {
  const opt = /\s*\(optional\)\s*$/i.test(text);
  return (
    <span className="flex items-baseline gap-1.5 text-[13px] font-semibold text-ink-strong">
      {opt ? text.replace(/\s*\(optional\)\s*$/i, '') : text}
      {opt && <span className="text-[11.5px] font-normal text-ink-subtle">Optional</span>}
    </span>
  );
}
const TONE: Record<string, [string, string]> = { ok: ['var(--success-bg)', 'var(--success-fg)'], bad: ['var(--danger-bg)', 'var(--danger-fg)'], warn: ['var(--warning-bg)', 'var(--warning-fg)'], info: ['var(--info-bg)', 'var(--info)'] };

type SetV = (k: string, val: any) => void;
const fmtBytes = (n: number) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${Math.round(n / 102.4) / 10} KB` : `${Math.round(n / 104857.6) / 10} MB`);

/** A drop zone: drop a file or browse; once read, the file is shown as a card with Replace and Remove. */
function FileDrop({ f, v, set, hint }: { f: Extract<FormField, { type: 'file' }>; v: FormValues; set: SetV; hint: React.ReactNode }) {
  const input = React.useRef<HTMLInputElement>(null);
  const [over, setOver] = React.useState(false);
  const [size, setSize] = React.useState<number | null>(null);
  const [bad, setBad] = React.useState('');
  const exts = (f.accept ?? '').split(',').map((x) => x.trim()).filter((x) => x.startsWith('.'));
  const read = (file: File | undefined) => {
    if (!file) return;
    if (exts.length && !exts.some((x) => file.name.toLowerCase().endsWith(x))) return setBad(`${file.name} is not a ${exts.join(', ')} file.`);
    setBad('');
    setSize(file.size);
    set(f.k, file.name);
    void file.text().then((text) => set(f.into, text));
  };
  const name = v[f.k] as string | undefined;
  const content = String(v[f.into] ?? '');
  const lines = content ? content.split(/\r?\n/).filter((l) => l.trim()).length : 0;
  const download = () => {
    if (!f.example) return;
    const url = URL.createObjectURL(new Blob([f.example.text], { type: 'text/csv;charset=utf-8' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: f.example.name });
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-3">
        <FieldLabel text={f.label} />
        {f.example && (
          <button type="button" onClick={download} className="inline-flex items-center gap-1 text-[12.5px] font-medium text-brand hover:underline">
            <Download size={13} /> Download a template
          </button>
        )}
      </div>
      <input ref={input} type="file" accept={f.accept} className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => { read(e.target.files?.[0]); e.target.value = ''; }} />
      {name ? (
        <div className="flex items-center gap-3 rounded-lg border border-line-subtle bg-surface px-3.5 py-3">
          <span className="grid h-10 w-10 flex-none place-items-center rounded-lg bg-brand-tint text-brand">
            <FileText size={19} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="ellipsis block text-[13.5px] font-semibold text-ink-strong">{name}</span>
            <span className="block text-[12px] text-ink-muted">
              {[size != null ? fmtBytes(size) : '', lines ? `${lines} ${lines === 1 ? 'line' : 'lines'}` : 'Reading…'].filter(Boolean).join(' · ')}
            </span>
          </span>
          <Button type="button" size="xs" variant="outline" onClick={() => input.current?.click()}>
            Replace
          </Button>
          <button type="button" aria-label="Remove file" title="Remove file" onClick={() => { set(f.k, ''); set(f.into, ''); setSize(null); }} className="rounded-md p-1.5 text-ink-muted hover:bg-surface-hover hover:text-danger-fg">
            <X size={15} />
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => input.current?.click()}
          onDragOver={(e) => { e.preventDefault(); setOver(true); }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); read(e.dataTransfer.files?.[0]); }}
          className={cn(
            'flex flex-col items-center gap-2 rounded-lg border-2 border-dashed px-4 py-7 text-center transition-colors focus-visible:shadow-focus focus-visible:outline-none',
            over ? 'border-brand bg-brand-tint' : 'border-line bg-surface-sunken hover:border-brand',
          )}
        >
          <span className="grid h-11 w-11 place-items-center rounded-full bg-surface text-brand shadow-sm">
            <UploadCloud size={21} />
          </span>
          <span className="text-[13.5px] text-ink-strong">
            <span className="font-semibold text-brand">Choose a file</span> or drag it here
          </span>
          {exts.length > 0 && <span className="text-[12px] text-ink-muted">{exts.map((x) => x.slice(1).toUpperCase()).join(', ')}</span>}
        </button>
      )}
      {bad && <div className="text-[12.5px] text-danger-fg">{bad}</div>}
      {hint}
    </div>
  );
}

const TERM_TONE = { ok: 'bg-success-bg text-success-fg', bad: 'bg-danger-bg text-danger-fg', neutral: 'bg-surface-sunken text-ink-body' } as const;

/** Terms as chips: type and press Enter (or ;) to add; Backspace on an empty box removes the last; pasted lines are split. */
function TermsField({ f, v, set, hint }: { f: Extract<FormField, { type: 'terms' }>; v: FormValues; set: SetV; hint: React.ReactNode }) {
  const [draft, setDraft] = React.useState('');
  const id = React.useId();
  const terms = String(v[f.k] ?? '').split(/\r?\n/).map((t) => t.trim()).filter(Boolean);
  const put = (next: string[]) => set(f.k, [...new Set(next)].join('\n'));
  const add = (text: string) => {
    const more = text.split(/\r?\n|;/).map((t) => t.trim()).filter(Boolean);
    if (more.length) put([...terms, ...more]);
    setDraft('');
  };
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id}>
        <FieldLabel text={f.label} />
      </label>
      <div className="flex min-h-10 flex-wrap items-center gap-1.5 rounded-md border border-line bg-surface px-2 py-1.5 transition-colors focus-within:border-brand focus-within:shadow-focus hover:border-[var(--border-strong)]">
        {terms.map((t) => (
          <span key={t} className={cn('inline-flex max-w-full items-center gap-1 rounded-full py-0.5 pl-2.5 pr-1 text-[12.5px] font-medium', TERM_TONE[f.tone ?? 'neutral'])}>
            <span className="truncate">{f.tone === 'bad' ? `not ${t}` : t}</span>
            <button type="button" aria-label={`Remove ${t}`} onClick={() => put(terms.filter((x) => x !== t))} className="rounded-full p-0.5 opacity-60 hover:bg-black/5 hover:opacity-100">
              <X size={12} />
            </button>
          </span>
        ))}
        <input
          id={id}
          value={draft}
          placeholder={terms.length ? '' : f.ph}
          onChange={(e) => (/[;\n]/.test(e.target.value) ? add(e.target.value) : setDraft(e.target.value))}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault(); // never submits the form
              add(draft);
            } else if (e.key === 'Backspace' && !draft && terms.length) put(terms.slice(0, -1));
          }}
          onPaste={(e) => {
            const text = e.clipboardData.getData('text');
            if (/[;\n]/.test(text)) {
              e.preventDefault();
              add(draft + text);
            }
          }}
          onBlur={() => draft.trim() && add(draft)}
          className="h-7 min-w-[140px] flex-1 bg-transparent px-1 text-[14px] text-ink-strong outline-none placeholder:text-ink-subtle"
        />
      </div>
      {hint}
    </div>
  );
}

function FieldView({ f, v, set }: { f: FormField; v: FormValues; set: (k: string, val: any) => void }) {
  // a hint is a short pointer under the field (an example, a format); long explanations are not shown
  const hint = 'hint' in f && f.hint && f.hint.length <= 120 ? <div className="text-[12px] leading-snug text-ink-muted">{f.hint}</div> : null;
  switch (f.type) {
    case 'text':
    case 'num':
      return (
        <label className="flex flex-col gap-1.5">
          <FieldLabel text={f.label} />
          <input type={f.type === 'num' ? 'number' : f.secret ? 'password' : 'text'} autoComplete={f.secret ? 'new-password' : undefined} value={v[f.k] ?? ''} placeholder={f.ph} disabled={f.ro} onChange={(e) => set(f.k, e.target.value)} className={cn(inputCls, (f.secret || f.type === 'num') && 'font-mono text-[13.5px]')} />
          {hint}
        </label>
      );
    case 'textarea':
      return (
        <label className="flex flex-col gap-1.5">
          <FieldLabel text={f.label} />
          <textarea value={v[f.k] ?? ''} placeholder={f.ph} rows={f.rows ?? 5} onChange={(e) => set(f.k, e.target.value)} className={areaCls} />
          {hint}
        </label>
      );
    case 'file':
      return <FileDrop f={f} v={v} set={set} hint={hint} />;
    case 'terms':
      return <TermsField f={f} v={v} set={set} hint={hint} />;
    case 'heading':
      return (
        <div className="-mb-2 flex flex-col gap-0.5 border-b border-line-subtle pb-2 [&:not(:first-child)]:mt-2">
          <span className="text-[12px] font-semibold uppercase tracking-[.06em] text-ink-muted">{f.label}</span>
          {f.sub && <span className="text-[12.5px] text-ink-muted">{f.sub}</span>}
        </div>
      );
    case 'select':
      return (
        <label className="flex flex-col gap-1.5">
          <FieldLabel text={f.label} />
          <select value={v[f.k] || f.opts[0] || ''} onChange={(e) => set(f.k, e.target.value)} className={cn(inputCls, 'cursor-pointer pr-8')}>
            {f.opts.map((o) => (
              <option key={o} value={o}>
                {f.labels?.[o] ?? o}
              </option>
            ))}
          </select>
          {hint}
        </label>
      );
    case 'chips': {
      const val: string[] = v[f.k] ?? [];
      return (
        <div className="flex flex-col gap-1.5">
          <FieldLabel text={f.label} />
          <div className="flex flex-wrap gap-1.5" role="group" aria-label={f.label}>
            {f.opts.map((o) => {
              const on = val.includes(o);
              return (
                <button
                  key={o}
                  type="button"
                  aria-pressed={on}
                  onClick={() => set(f.k, on ? val.filter((x) => x !== o) : [...val, o])}
                  className={cn('inline-flex h-8 select-none items-center gap-1.5 rounded-full border px-3 text-[13px] transition-colors focus-visible:shadow-focus focus-visible:outline-none', on ? 'border-brand bg-brand-tint font-medium text-brand' : 'border-line bg-surface text-ink-body hover:border-[var(--border-strong)]')}
                >
                  {on ? <Check size={13} /> : <Plus size={13} className="text-ink-subtle" />}
                  {o}
                </button>
              );
            })}
            {!f.opts.length && <span className="text-[13px] text-ink-muted">None available</span>}
          </div>
          {hint}
        </div>
      );
    }
    case 'note': {
      // explanations are not shown: a form says what to fill, not how the platform works.
      // Results (ok), warnings and errors still are.
      if (!f.tone || f.tone === 'info') return null;
      const [bg, fg] = TONE[f.tone];
      return (
        <div className="whitespace-pre-line rounded-md border-l-[3px] px-3.5 py-2.5 text-[13px] leading-[1.5]" style={{ background: bg, color: fg, borderColor: fg }}>
          {f.label && <div className="mb-0.5 font-semibold">{f.label}</div>}
          {f.text}
        </div>
      );
    }
    case 'button':
      return (
        <div>
          <Button type="button" size="sm" variant="outline" onClick={f.click}>
            {f.label}
          </Button>
          {f.hint && <div className="mt-1 text-xs text-ink-muted">{f.hint}</div>}
        </div>
      );
    case 'kv':
      return (
        <div className="overflow-hidden rounded-md border border-line-subtle">
          {f.label && <div className="border-b border-line-subtle bg-surface-sunken px-4 py-2.5 text-[13px] font-semibold text-ink-strong">{f.label}</div>}
          {f.rows.map(([k, val], i) => (
            <div key={i} className="grid gap-4 border-t border-line-subtle px-4 py-2 text-[13px] first:border-t-0" style={{ gridTemplateColumns: 'minmax(120px,170px) minmax(0,1fr)' }}>
              <span className="text-ink-muted">{k}</span>
              <span className="font-medium text-ink-strong [overflow-wrap:anywhere]">{val == null || val === '' ? '—' : String(val)}</span>
            </div>
          ))}
        </div>
      );
    case 'dgm':
      return (
        <div>
          {f.label && <div className="mb-1.5 text-[13px] font-semibold">{f.label}</div>}
          <Diagram spec={f.dgm} />
        </div>
      );
    case 'custom':
      return (
        <div className="flex flex-col gap-1.5">
          {f.label && <FieldLabel text={f.label} />}
          {f.render(v, set)}
        </div>
      );
  }
}

function FormDialog({ state, set }: { state: FormState; set: React.Dispatch<React.SetStateAction<FormState | null>> }) {
  /** the user typed or picked something: closing asks first */
  const [dirty, setDirty] = React.useState(false);
  const [leaving, setLeaving] = React.useState(false);
  const setV = (k: string, val: any) => {
    setDirty(true);
    setLeaving(false);
    set((s) => (s ? ({ ...s, err: '', v: { ...s.v, [k]: val } } as FormState) : s));
  };
  const close = () => (dirty && !leaving ? setLeaving(true) : set(null));
  /** builders may set defaults while building fields: that is not the user's input */
  const setQuiet = (k: string, val: any) => set((s) => (s ? ({ ...s, v: { ...s.v, [k]: val } } as FormState) : s));
  /** close this dialog unless the save/finish handler opened another one */
  const closeIfSame = (snapshot: FormState) => set((s) => (s === snapshot ? null : s));
  const isWiz = 'wiz' in state;
  const fields = isWiz ? state.wiz.fields(state.step, state.v, setQuiet) : state.fields;
  const title = isWiz ? state.wiz.title : state.title;
  const simple = !isWiz && fields.length <= 4 && !fields.some((f) => f.type === 'chips');
  const width = fields.some((f) => f.type === 'custom' && f.wide) ? 1080 : simple ? 520 : isWiz ? (fields.some((f) => f.type === 'dgm') ? 920 : 760) : 640;
  const wiz = 'wiz' in state ? state.wiz : null;
  const skipped = (i: number) => !!wiz?.skip?.(i, state.v);
  /** next / previous step that applies (-1 / steps.length when none) */
  const nextStep = (from: number, dir: 1 | -1) => {
    let i = from + dir;
    while (wiz && i >= 0 && i < wiz.steps.length && skipped(i)) i += dir;
    return i;
  };
  const shown = wiz ? wiz.steps.map((l, i) => ({ l, i })).filter((s) => !skipped(s.i)) : [];
  const last = isWiz && !!wiz && nextStep(state.step, 1) >= wiz.steps.length;
  const saveL = isWiz ? (last ? state.wiz.finishL : 'Next') : state.saveL;

  const [busy, setBusy] = React.useState(false);
  /** apply a save result: close on '', else show the error (async results resolve first) */
  const settle = (r: SaveResult, failed: FormState) => {
    if (!(r instanceof Promise)) return r ? set(failed) : closeIfSame(state);
    setBusy(true);
    r.then(
      (e) => { setBusy(false); if (e) set((s) => (s === state ? { ...failed, err: e } : s)); else closeIfSame(state); },
      (e) => { setBusy(false); set((s) => (s === state ? { ...failed, err: e instanceof Error ? e.message : String(e) } : s)); },
    );
  };
  const save = () => {
    if (busy) return;
    if (isWiz) {
      const vals = { ...state.v };
      const e = state.wiz.validate(state.step, vals, (k, val) => { vals[k] = val; });
      if (e) return set({ ...state, v: vals, err: e });
      if (!last) return set({ ...state, v: vals, step: nextStep(state.step, 1), err: '' });
      const r = state.wiz.finish(vals);
      return settle(r, { ...state, v: vals, err: typeof r === 'string' ? r : '' });
    }
    const r = state.save(state.v);
    return settle(r, { ...state, err: typeof r === 'string' ? r : '' });
  };

  return (
    <Shell
      title={title}
      sub={isWiz && shown.length > 1 ? `Step ${shown.findIndex((s) => s.i === state.step) + 1} of ${shown.length} · ${state.wiz.steps[state.step]}` : undefined}
      width={width}
      onClose={close}
      onSubmit={save}
      footer={
        leaving ? (
          <>
            <span className="mr-auto self-center text-[13px] text-ink-body">Close without saving? What you entered will be lost.</span>
            <Button type="button" size="sm" variant="quiet" onClick={() => setLeaving(false)}>
              Keep editing
            </Button>
            <Button type="button" size="sm" variant="danger" onClick={() => set(null)}>
              Discard
            </Button>
          </>
        ) : (
          <>
            <Button type="button" size="sm" variant="quiet" onClick={close}>
              Cancel
            </Button>
            {isWiz && state.step > 0 && (
              <Button type="button" size="sm" variant="outline" onClick={() => set({ ...state, step: Math.max(0, nextStep(state.step, -1)), err: '' })}>
                Back
              </Button>
            )}
            <Button type="submit" size="sm" disabled={busy}>
              {busy ? 'Saving…' : saveL}
            </Button>
          </>
        )
      }
    >
      {isWiz && shown.length > 1 && (
        // stepper: done steps are clickable (go back), the current one is filled, later ones are muted
        <ol className="-mt-1 flex flex-wrap items-center gap-y-2" aria-label="Steps">
          {shown.map(({ l, i }, n) => {
            const done = i < state.step, cur = i === state.step;
            const dot = (
              <span className={cn('grid h-6 w-6 flex-none place-items-center rounded-full text-[11.5px] font-semibold', cur ? 'bg-brand text-white' : done ? 'bg-brand-tint text-brand' : 'border border-line bg-surface text-ink-subtle')}>
                {done ? <Check size={12} /> : n + 1}
              </span>
            );
            const label = <span className={cn('whitespace-nowrap text-[12.5px]', cur ? 'font-semibold text-ink-strong' : done ? 'text-ink-body' : 'text-ink-subtle')}>{l}</span>;
            return (
              <li key={l} aria-current={cur ? 'step' : undefined} className="flex items-center">
                {done ? (
                  <button type="button" title={`Back to ${l}`} onClick={() => set({ ...state, step: i, err: '' })} className="flex items-center gap-2 rounded-full pr-1 hover:underline focus-visible:shadow-focus focus-visible:outline-none">
                    {dot}
                    {label}
                  </button>
                ) : (
                  <span className="flex items-center gap-2">
                    {dot}
                    {label}
                  </span>
                )}
                {n < shown.length - 1 && <span aria-hidden className={cn('mx-2.5 h-px w-6', done ? 'bg-brand' : 'bg-line')} />}
              </li>
            );
          })}
        </ol>
      )}
      {fields.map((f, i) => (
        <FieldView key={i} f={f} v={state.v} set={setV} />
      ))}
      {state.err && <ErrorBox err={state.err} />}
    </Shell>
  );
}
