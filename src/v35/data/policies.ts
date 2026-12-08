/**
 * AI Governance · Policy Library: tenant-wide instructions that agents inherit.
 * Prompt templates pull the active policies of a tenant into an agent's system
 * prompt as policy blocks. KAP has no policy API yet, so the library is kept by
 * the console (per browser), starting from sample policies.
 */
import { createStore } from '@/engine/store';
import type { TenantKey } from '@/v35/iam';

export const POLICY_CATEGORIES = ['Grounding', 'Safety', 'Privacy', 'Language', 'Format', 'Scope', 'Compliance'] as const;
export type PolicyCategory = (typeof POLICY_CATEGORIES)[number];
export type PolicyStatus = 'Active' | 'Draft';

export interface Policy {
  id: string;
  name: string;
  category: PolicyCategory;
  /** the instruction text that goes into an agent's prompt */
  text: string;
  status: PolicyStatus;
  by: string;
  /** epoch ms */
  updated: number;
}

export type PolicyData = Record<string, Policy[]>;

const DAY = 86_400_000;
const SEED: Omit<Policy, 'updated'>[] = [
  { id: 'grounded-answers', name: 'Grounded answers', category: 'Grounding', status: 'Active', by: 'tenant_admin', text: 'Answer only from the tool results and collections you are given. Name the source of every figure. Never use outside knowledge for figures.' },
  { id: 'no-speculation', name: 'No speculation', category: 'Safety', status: 'Active', by: 'tenant_admin', text: 'If the data is not available, say so plainly. Never estimate, forecast or invent figures, dates or names.' },
  { id: 'personal-data', name: 'Personal data', category: 'Privacy', status: 'Active', by: 'tenant_admin', text: 'Never reveal personal data about individuals (names, ID numbers, phone numbers, email addresses), even when it appears in a source.' },
  { id: 'answer-language', name: 'Answer language', category: 'Language', status: 'Active', by: 'tenant_admin', text: 'Answer in the language of the question: Arabic or English. Keep indicator names as they appear in the source.' },
  { id: 'number-format', name: 'Numbers and periods', category: 'Format', status: 'Active', by: 'tenant_admin', text: 'Round figures to 2 decimal places and always give the unit. Write periods as "April 2026", "Q1 2026" or "2025", never as the first day of the period.' },
  { id: 'in-scope', name: 'Stay in scope', category: 'Scope', status: 'Active', by: 'tenant_admin', text: 'Answer only questions within your purpose. For anything else, say briefly what you can help with instead.' },
  { id: 'classified-data', name: 'Classified material', category: 'Compliance', status: 'Draft', by: 'tenant_admin', text: 'Do not quote documents marked Restricted or Confidential. Refer the user to the document owner instead.' },
];

const seedFor = (): Policy[] => SEED.map((p, i) => ({ ...p, updated: Date.now() - (i + 2) * 7 * DAY }));

const STORAGE_KEY = 'kap.policies';
const TENANTS: TenantKey[] = ['sceai', 'econ', 'sandbox'];

function load(): PolicyData {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const d = JSON.parse(raw) as PolicyData;
      if (d && typeof d === 'object') return d;
    }
  } catch {
    /* storage unavailable or corrupt: start from the samples */
  }
  return Object.fromEntries(TENANTS.map((t) => [t, seedFor()]));
}

export const policyStore = createStore<PolicyData>(load);

const persist = () => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(policyStore.get()));
  } catch {
    /* storage unavailable: the change lasts for this session */
  }
};

export const policiesOf = (t: string, d: PolicyData = policyStore.get()): Policy[] => d[t] ?? [];
export const activePolicies = (t: string, d?: PolicyData) => policiesOf(t, d).filter((p) => p.status === 'Active');

export const slugOf = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);

/** '' when valid, else the message for the form. */
export function validatePolicy(t: string, v: { name?: string; text?: string; category?: string }, editing?: string): string {
  const name = String(v.name ?? '').trim();
  if (name.length < 3) return 'Enter a policy name (at least 3 characters).';
  if (!POLICY_CATEGORIES.includes(v.category as PolicyCategory)) return 'Choose a category.';
  const text = String(v.text ?? '').trim();
  if (text.length < 10) return 'Enter the instruction agents must follow.';
  if (text.length > 2000) return 'Keep the instruction under 2,000 characters.';
  const id = slugOf(name);
  if (!id) return 'Use letters or digits in the name.';
  if (policiesOf(t).some((p) => p.id === id && p.id !== editing)) return 'A policy with this name exists.';
  return '';
}

/** Create (no `editing`) or update a policy. Returns its id. */
export function savePolicy(t: string, v: { name: string; category: string; text: string; status: string }, by: string, editing?: string): string {
  const id = editing ?? slugOf(v.name);
  policyStore.update((d) => {
    const list = (d[t] ??= []);
    const next: Policy = { id, name: v.name.trim(), category: v.category as PolicyCategory, text: v.text.trim(), status: v.status === 'Draft' ? 'Draft' : 'Active', by, updated: Date.now() };
    const i = list.findIndex((p) => p.id === id);
    if (i >= 0) list[i] = next;
    else list.unshift(next);
  });
  persist();
  return id;
}

export function setPolicyStatus(t: string, id: string, status: PolicyStatus, by: string) {
  policyStore.update((d) => {
    const p = (d[t] ?? []).find((x) => x.id === id);
    if (p) Object.assign(p, { status, by, updated: Date.now() });
  });
  persist();
}

export function deletePolicy(t: string, id: string) {
  policyStore.update((d) => {
    d[t] = (d[t] ?? []).filter((p) => p.id !== id);
  });
  persist();
}
