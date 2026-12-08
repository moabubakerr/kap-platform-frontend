import { beforeEach, describe, expect, it, vi } from 'vitest';

const server: Record<string, { n: number; at: string; by: string; note: string; blocks: any[]; text: string }[]> = {};
vi.mock('@/api/platformPrompts', () => ({
  listPromptVersions: vi.fn(async (_tid: string, agent: string) => ({ items: [...(server[agent] ?? [])].reverse() })),
  addPromptVersion: vi.fn(async (_tid: string, agent: string, b: { text: string; blocks: any[]; by: string; note: string }) => {
    const l = (server[agent] ??= []);
    if (l.length && l[l.length - 1].text === b.text) return l[l.length - 1];
    const r = { n: l.length + 1, at: '2026-12-08T10:00:00Z', ...b };
    l.push(r);
    return r;
  }),
  renamePromptHistory: vi.fn(async () => undefined),
}));

import { promptVersionStore, savePromptVersion, versionsOf } from './promptBlocks';
import { sharePromptVersion, syncPromptVersions } from './promptSync';

beforeEach(() => {
  for (const k of Object.keys(server)) delete server[k];
  globalThis.localStorage?.clear();
  promptVersionStore.reset();
});

describe('shared prompt versions', () => {
  it('shows versions another client saved (e.g. the setup script), with blocks from the text', async () => {
    server.askai_data_agent = [{ n: 1, at: '2026-12-08T09:00:00Z', by: 'Ask AI setup', note: 'Set by the Ask AI setup script', blocks: [], text: 'You are the data step.' }];
    expect(await syncPromptVersions('tid', 'sceai', 'askai_data_agent')).toBe(true);
    const [v] = versionsOf('sceai', 'askai_data_agent');
    expect(v).toMatchObject({ n: 1, by: 'Ask AI setup', text: 'You are the data step.' });
    expect(v.blocks.length).toBeGreaterThan(0);
  });

  it('uploads versions saved only in this browser once, oldest first', async () => {
    savePromptVersion('sceai', 'a1', [], 'first', 'me', '');
    savePromptVersion('sceai', 'a1', [], 'second', 'me', '');
    await syncPromptVersions('tid', 'sceai', 'a1');
    expect(server.a1.map((x) => x.text)).toEqual(['first', 'second']);
    expect(versionsOf('sceai', 'a1').map((x) => x.text)).toEqual(['second', 'first']);
  });

  it('shares a new version', async () => {
    const v = savePromptVersion('sceai', 'a2', [], 'hello', 'me', 'note')!;
    expect(await sharePromptVersion('tid', 'sceai', 'a2', v)).toBe('');
    expect(server.a2).toHaveLength(1);
  });
});
