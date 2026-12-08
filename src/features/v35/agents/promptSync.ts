/**
 * Keeps this browser's prompt versions in step with the platform, where they are shared.
 * The platform's history wins; versions saved only in this browser before the platform kept
 * them are uploaded once (oldest first) when the platform has none for that agent.
 */
import { addPromptVersion, listPromptVersions, renamePromptHistory, type PromptVersionRec } from '@/api/platformPrompts';
import { setPromptVersions, versionsOf, type PromptBlock, type PromptVersion } from './promptBlocks';

export const fromRec = (r: PromptVersionRec): PromptVersion => ({
  n: r.n,
  at: Date.parse(r.at) || Date.now(),
  by: r.by,
  note: r.note,
  blocks: (r.blocks ?? []) as PromptBlock[],
  text: r.text,
});

/** Load the shared history into the store. Returns false when the platform could not be reached. */
export async function syncPromptVersions(tid: string, tenant: string, agent: string): Promise<boolean> {
  try {
    let items = (await listPromptVersions(tid, agent)).items;
    const local = versionsOf(tenant, agent);
    if (!items.length && local.length) {
      for (const v of [...local].reverse()) await addPromptVersion(tid, agent, { text: v.text, blocks: v.blocks, by: v.by, note: v.note });
      items = (await listPromptVersions(tid, agent)).items;
    }
    if (items.length) setPromptVersions(tenant, agent, items.map(fromRec));
    return true;
  } catch {
    return false;
  }
}

/** Keep a version saved in this browser in the shared history too. Returns '' or a warning. */
export async function sharePromptVersion(tid: string, tenant: string, agent: string, v: Pick<PromptVersion, 'text' | 'blocks' | 'by' | 'note'>): Promise<string> {
  try {
    await addPromptVersion(tid, agent, { text: v.text, blocks: v.blocks, by: v.by, note: v.note });
    await syncPromptVersions(tid, tenant, agent);
    return '';
  } catch {
    return 'The prompt is saved in KAP, but its version history could not be saved in the platform: it is kept in this browser only.';
  }
}

export async function renameSharedPromptHistory(tid: string, tenant: string, from: string, to: string): Promise<void> {
  try {
    await renamePromptHistory(tid, from, to);
    await syncPromptVersions(tid, tenant, to);
  } catch {
    /* the browser copy was renamed already */
  }
}
