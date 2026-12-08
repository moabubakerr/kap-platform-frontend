import { beforeEach, describe, expect, it } from 'vitest';
import { policyStore, savePolicy, setPolicyStatus, validatePolicy } from '@/v35/data/policies';
import {
  applyTemplate, block, blocksOf, compose, fromEdited, fromText, promptVersionStore, savePromptVersion, setBlocks, TEMPLATES, versionsOf, withSearch,
} from './promptBlocks';
import { BLOCK_START } from './searchBlock';

beforeEach(() => {
  globalThis.localStorage?.clear();
  policyStore.reset();
  promptVersionStore.reset();
});

describe('prompt blocks', () => {
  it('composes non-empty blocks in order, separated by a blank line', () => {
    expect(compose([block('role', 'You are A.'), block('text', '   '), block('rules', '- Never B.\n')])).toBe('You are A.\n\n- Never B.');
  });

  it('turns a text prompt into blocks, with the search instructions as their own block', () => {
    expect(fromText('')).toEqual([]);
    const b = fromText(`Be brief.\n\n${BLOCK_START}\n- Always call hybrid_search.`);
    expect(b.map((x) => x.kind)).toEqual(['text', 'search']);
    expect(compose(b)).toBe(`Be brief.\n\n${BLOCK_START}\n- Always call hybrid_search.`);
  });

  it('reads blocks from the form values, else from the text', () => {
    const v: Record<string, unknown> = { prompt: 'Hello' };
    expect(blocksOf(v, 'prompt').map((x) => x.text)).toEqual(['Hello']);
    setBlocks((k, val) => (v[k] = val), 'prompt', [block('role', 'A'), block('task', 'B')]);
    expect(v.prompt).toBe('A\n\nB');
    expect(blocksOf(v, 'prompt')).toHaveLength(2);
  });

  it('replaces the search block, or adds it after a role line when the prompt is empty', () => {
    expect(withSearch([], 'S1', 'You are X.').map((b) => [b.kind, b.text])).toEqual([['role', 'You are X.'], ['search', 'S1']]);
    const once = withSearch([block('text', 'Be brief.')], 'S1', 'R');
    expect(compose(withSearch(once, 'S2', 'R'))).toBe('Be brief.\n\nS2');
  });
});

describe('editing the prompt text', () => {
  const role = block('role', 'You are A.');
  const pol = block('policy', 'Never invent figures.', 'no-speculation');
  const fmt = block('format', 'Be brief.');

  it('keeps untouched blocks, keeps the kind of an edited block, and adds new text as free text', () => {
    const out = fromEdited('You are A and B.\n\nNever invent figures.\n\nBe brief.\n\nThanks.', [role, pol, fmt]);
    expect(out.map((b) => [b.kind, b.text, b.policy])).toEqual([
      ['role', 'You are A and B.', undefined],
      ['policy', 'Never invent figures.', 'no-speculation'],
      ['format', 'Be brief.', undefined],
      ['text', 'Thanks.', undefined],
    ]);
    expect(out[0].id).toBe(role.id);
  });

  it('turns an edited policy into free text and drops deleted blocks', () => {
    const out = fromEdited('You are A.\n\nNever invent any figures.', [role, pol, fmt]);
    expect(out.map((b) => [b.kind, b.text])).toEqual([['role', 'You are A.'], ['text', 'Never invent any figures.']]);
  });
});

describe('templates use the Policy Library', () => {
  it('adds the tenant’s active policies of the template’s categories, in category order', () => {
    const tpl = TEMPLATES.find((t) => t.id === 'indicator-analyst')!;
    const b = applyTemplate(tpl, 'sceai');
    const pols = b.filter((x) => x.kind === 'policy').map((x) => x.policy);
    expect(pols).toEqual(['grounded-answers', 'no-speculation', 'number-format', 'answer-language']);
  });

  it('leaves out drafts and picks up new policies', () => {
    setPolicyStatus('sceai', 'no-speculation', 'Draft', 'me');
    savePolicy('sceai', { name: 'Cite the period', category: 'Grounding', text: 'Always name the period of every figure.', status: 'Active' }, 'me');
    const pols = applyTemplate(TEMPLATES.find((t) => t.id === 'indicator-analyst')!, 'sceai').filter((x) => x.kind === 'policy').map((x) => x.policy);
    expect(pols).not.toContain('no-speculation');
    expect(pols).toContain('cite-the-period');
  });
});

describe('policies', () => {
  it('validates name, category, text and duplicates', () => {
    expect(validatePolicy('sceai', { name: 'ab', category: 'Safety', text: 'Long enough text' })).toMatch(/name/);
    expect(validatePolicy('sceai', { name: 'Fine name', category: 'Nope', text: 'Long enough text' })).toMatch(/category/);
    expect(validatePolicy('sceai', { name: 'Fine name', category: 'Safety', text: 'short' })).toMatch(/instruction/);
    expect(validatePolicy('sceai', { name: 'Grounded answers', category: 'Safety', text: 'Long enough text' })).toMatch(/exists/);
    expect(validatePolicy('sceai', { name: 'Grounded answers', category: 'Safety', text: 'Long enough text' }, 'grounded-answers')).toBe('');
  });
});

describe('prompt versions', () => {
  it('numbers saved prompts per tenant and agent, and skips an unchanged save', () => {
    const b = [block('role', 'A')];
    expect(savePromptVersion('sceai', 'Agent_1', b, 'A', 'me', 'first')?.n).toBe(1);
    expect(savePromptVersion('sceai', 'agent_1', b, 'A', 'me', '')).toBeNull();
    expect(savePromptVersion('sceai', 'agent_1', b, 'A2', 'me', 'second')?.n).toBe(2);
    expect(versionsOf('sceai', 'AGENT_1').map((v) => v.n)).toEqual([2, 1]);
    expect(versionsOf('sandbox', 'agent_1')).toEqual([]);
  });
});
