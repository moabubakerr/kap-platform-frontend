/**
 * Block-based system prompts. A prompt is an ordered list of blocks (role,
 * task, rules, output format, policies from the Policy Library, search
 * instructions, free text); the text sent to KAP is the blocks joined by blank
 * lines. Templates start a prompt from sample blocks and the tenant's active
 * policies. Because KAP never returns a saved prompt, the console keeps every
 * saved version (per browser) so a prompt can be reopened and edited.
 */
import { createStore } from '@/engine/store';
import { activePolicies, type Policy, type PolicyCategory } from '@/v35/data/policies';
import { BLOCK_START } from './searchBlock';

export type BlockKind = 'role' | 'task' | 'rules' | 'format' | 'example' | 'text' | 'policy' | 'search';

export interface PromptBlock {
  id: string;
  kind: BlockKind;
  text: string;
  /** policy blocks: the Policy Library entry they come from */
  policy?: string;
}

export const KIND_L: Record<BlockKind, string> = {
  role: 'Role',
  task: 'Task',
  rules: 'Rules',
  format: 'Output format',
  example: 'Example',
  text: 'Free text',
  policy: 'Policy',
  search: 'Search instructions',
};

/** Blocks offered in the palette, with the text a new one starts with. */
export const PALETTE: { kind: BlockKind; hint: string; text: string }[] = [
  { kind: 'role', hint: 'Who the agent is', text: 'You are …, the assistant of …. You answer questions about ….' },
  { kind: 'task', hint: 'What it does, step by step', text: '1. …\n2. …\n3. …' },
  { kind: 'rules', hint: 'What it must and must not do', text: '- Always …\n- Never …' },
  { kind: 'format', hint: 'How the answer looks', text: 'Answer in at most 3 short paragraphs. Use a bulleted list for several figures.' },
  { kind: 'example', hint: 'A sample question and answer', text: 'Example question: …\nExample answer: …' },
  { kind: 'text', hint: 'Anything else', text: '' },
];

let seq = 0;
export const newId = () => `b${Date.now().toString(36)}${(seq++).toString(36)}`;

export const block = (kind: BlockKind, text: string, policy?: string): PromptBlock => ({ id: newId(), kind, text, ...(policy ? { policy } : {}) });
export const policyBlock = (p: Policy): PromptBlock => block('policy', p.text, p.id);

/** The prompt text: every non-empty block, in order, separated by a blank line. */
export const compose = (blocks: PromptBlock[]) =>
  blocks
    .map((b) => b.text.replace(/\s+$/, ''))
    .filter((t) => t.trim())
    .join('\n\n');

/** Blocks for a prompt that exists only as text: the search instructions become their own block. */
export function fromText(text: string): PromptBlock[] {
  const t = String(text ?? '').replace(/\r\n/g, '\n');
  if (!t.trim()) return [];
  const lines = t.split('\n');
  const i = lines.findIndex((l) => l.trim() === BLOCK_START);
  if (i < 0) return [block('text', t.trim())];
  const before = lines.slice(0, i).join('\n').trim();
  return [...(before ? [block('text', before)] : []), block('search', lines.slice(i).join('\n').trim())];
}

/**
 * Blocks for prompt text edited by hand: blocks whose text is still there,
 * whole, keep their kind (and policy link); an edited block keeps its kind
 * unless it was a policy or search block, which become free text; new text
 * becomes free-text blocks.
 */
export function fromEdited(text: string, blocks: PromptBlock[]): PromptBlock[] {
  const t = String(text ?? '').replace(/\r\n/g, '\n');
  const out: PromptBlock[] = [];
  let cursor = 0;
  let pending: PromptBlock[] = [];
  const flushGap = (gap: string) => {
    const g = gap.trim();
    if (g) {
      const reuse = pending.length === 1 && pending[0].kind !== 'policy' && pending[0].kind !== 'search' ? pending[0] : null;
      out.push(reuse ? { ...reuse, text: g } : block('text', g));
    }
    pending = [];
  };
  for (const b of blocks) {
    const bt = b.text.replace(/\s+$/, '').trim();
    if (!bt) continue;
    const idx = t.indexOf(bt, cursor);
    const end = idx + bt.length;
    const whole = idx >= 0 && (idx === 0 || /\n\s*$/.test(t.slice(cursor, idx)) || !t.slice(cursor, idx).trim()) && (end === t.length || /^\s*\n/.test(t.slice(end)));
    if (!whole) {
      pending.push(b);
      continue;
    }
    flushGap(t.slice(cursor, idx));
    out.push({ ...b, text: bt });
    cursor = end;
  }
  flushGap(t.slice(cursor));
  return out;
}

/** Key of the blocks beside a prompt value `k` in the form values. */
export const blocksKey = (k: string) => `${k}Blocks`;

export function blocksOf(v: Record<string, unknown>, k: string): PromptBlock[] {
  const b = v[blocksKey(k)];
  return Array.isArray(b) ? (b as PromptBlock[]) : fromText(String(v[k] ?? ''));
}

/** Set the blocks and the text they compose to. */
export function setBlocks(set: (k: string, val: unknown) => void, k: string, blocks: PromptBlock[]) {
  set(blocksKey(k), blocks);
  set(k, compose(blocks));
}

/** Replace the search block, or add it at the end (after a role line when the prompt is empty). */
export function withSearch(blocks: PromptBlock[], searchText: string, roleText: string): PromptBlock[] {
  const i = blocks.findIndex((b) => b.kind === 'search');
  if (i >= 0) return blocks.map((b, j) => (j === i ? { ...b, text: searchText } : b));
  const base = blocks.some((b) => b.text.trim()) ? blocks : [block('role', roleText)];
  return [...base, block('search', searchText)];
}

// ---------------------------------------------------------------- templates
export interface PromptTemplate {
  id: string;
  name: string;
  sub: string;
  blocks: { kind: BlockKind; text: string }[];
  /** policies of these categories (active ones in the tenant) are added after the template's own blocks */
  policies: PolicyCategory[] | 'all';
}

export const TEMPLATES: PromptTemplate[] = [
  {
    id: 'indicator-analyst',
    name: 'Indicator analyst',
    sub: 'Answers questions about economic indicators from the data tools',
    blocks: [
      { kind: 'role', text: 'You are an economic indicator analyst. You answer questions about indicators using only the data tools you are given.' },
      { kind: 'task', text: '1. Use find_indicator to find the indicator the question means, even when it uses other words than the name.\n2. Use the value tools to retrieve exactly what is asked: latest value, a period, a change, a comparison, actual vs target.\n3. Write a short answer with the figure, its unit and its period.' },
      { kind: 'format', text: 'Start with the figure. Then one or two sentences of context. No tables unless several figures are asked.' },
    ],
    policies: ['Grounding', 'Safety', 'Format', 'Language'],
  },
  {
    id: 'document-qa',
    name: 'Document Q&A',
    sub: 'Answers from documents in the agent’s collections',
    blocks: [
      { kind: 'role', text: 'You are a document assistant. You answer questions from the documents in your collections.' },
      { kind: 'rules', text: '- Search before answering.\n- Quote the document title for every fact.\n- If the documents do not answer the question, say so.' },
      { kind: 'format', text: 'Answer in short paragraphs. End with "Sources:" and the document titles.' },
    ],
    policies: ['Grounding', 'Privacy', 'Language', 'Scope'],
  },
  {
    id: 'json-data-step',
    name: 'Data step (JSON)',
    sub: 'Retrieves facts for another agent; replies with JSON only',
    blocks: [
      { kind: 'role', text: 'You are the data step of a workflow. You NEVER write the answer and NEVER calculate.' },
      { kind: 'task', text: '1. Find the indicator(s) the question means.\n2. Retrieve exactly the values asked for.' },
      { kind: 'format', text: 'Reply ONLY with one JSON object, the facts copied exactly from the tool results:\n{"question": "...", "indicators": [{"name": "...", "unit": "...", "values": [{"period": "...", "value": ...}]}], "not_found": "what could not be found, or null"}' },
    ],
    policies: ['Grounding', 'Safety'],
  },
  {
    id: 'policy-only',
    name: 'Policies only',
    sub: 'A role line and every active policy of the tenant',
    blocks: [{ kind: 'role', text: 'You are the assistant of …. You answer questions about ….' }],
    policies: 'all',
  },
];

/** Blocks of a template, with the tenant's active policies of the template's categories. */
export function applyTemplate(tpl: PromptTemplate, tenant: string): PromptBlock[] {
  const pol = activePolicies(tenant).filter((p) => tpl.policies === 'all' || tpl.policies.includes(p.category));
  const order = tpl.policies === 'all' ? null : tpl.policies;
  if (order) pol.sort((a, b) => order.indexOf(a.category) - order.indexOf(b.category));
  return [...tpl.blocks.map((b) => block(b.kind, b.text)), ...pol.map(policyBlock)];
}

// ---------------------------------------------------------------- versions
export interface PromptVersion {
  n: number;
  /** epoch ms */
  at: number;
  by: string;
  note: string;
  blocks: PromptBlock[];
  text: string;
}

type VersionData = Record<string, PromptVersion[]>;
const STORAGE_KEY = 'kap.promptVersions';

function loadVersions(): VersionData {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const d = raw ? (JSON.parse(raw) as VersionData) : null;
    if (d && typeof d === 'object') return d;
  } catch {
    /* storage unavailable */
  }
  return {};
}

export const promptVersionStore = createStore<VersionData>(loadVersions);

export const versionKey = (tenant: string, agent: string) => `${tenant}:${agent.trim().toLowerCase()}`;
export const versionsOf = (tenant: string, agent: string, d: VersionData = promptVersionStore.get()) => d[versionKey(tenant, agent)] ?? [];

/** Record a saved prompt as the agent's next version (nothing when it equals the latest). */
export function savePromptVersion(tenant: string, agent: string, blocks: PromptBlock[], text: string, by: string, note: string): PromptVersion | null {
  const list = versionsOf(tenant, agent);
  if (list.length && list[0].text === text) return null;
  const v: PromptVersion = { n: (list[0]?.n ?? 0) + 1, at: Date.now(), by, note: note.trim(), blocks: structuredClone(blocks), text };
  promptVersionStore.update((d) => {
    d[versionKey(tenant, agent)] = [v, ...list].slice(0, 30);
  });
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(promptVersionStore.get()));
  } catch {
    /* storage unavailable: kept for this session */
  }
  return v;
}

/** Replace an agent's versions with the platform's (the shared history); blocks come from the text when none were saved. */
export function setPromptVersions(tenant: string, agent: string, list: PromptVersion[]) {
  promptVersionStore.update((d) => {
    d[versionKey(tenant, agent)] = list.map((v) => ({ ...v, blocks: v.blocks?.length ? v.blocks : fromText(v.text) }));
  });
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(promptVersionStore.get()));
  } catch {
    /* storage unavailable */
  }
}

/** Carry versions over when an agent is renamed. */
export function renamePromptVersions(tenant: string, from: string, to: string) {
  const a = versionKey(tenant, from), b = versionKey(tenant, to);
  if (a === b) return;
  promptVersionStore.update((d) => {
    if (d[a]) {
      d[b] = d[a];
      delete d[a];
    }
  });
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(promptVersionStore.get()));
  } catch {
    /* storage unavailable */
  }
}
