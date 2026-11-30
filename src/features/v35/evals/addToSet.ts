/**
 * "Add to test set": turn a real question (from Monitoring, the Playground or a
 * workflow run) into a test question in one step. The agent's answer is shown,
 * and copied into the reference answer only on request (it may be wrong).
 */
import * as React from 'react';
import { useDialogs, type FormField } from '@/engine/dialogs';
import { addEvalCases, createEvalSet, listEvalSets } from '@/api/platformEval';
import { caseProblem, parseTerms, numbersOf } from './evalView';

export interface CaseSeed {
  question: string;
  /** the answer given (offered as the expected answer) */
  answer?: string | null;
  /** where it came from, kept as a tag ("monitoring", "playground", "workflow") */
  source: string;
}

const NEW_SET = 'New test set…';

export function useAddToTestSet(tenantId: string | null | undefined) {
  const d = useDialogs();
  return React.useCallback(
    async (seed: CaseSeed) => {
      if (!tenantId) return;
      let names: { id: string; name: string }[] = [];
      try {
        names = (await listEvalSets(tenantId)).items.map((s) => ({ id: s.id, name: s.name }));
      } catch (e) {
        d.info('Add to test set', `Could not load the test sets from the platform API: ${e instanceof Error ? e.message : String(e)}`);
        return;
      }
      // suggestions only: the agent's answer may be wrong, so it is never taken as the reference by itself
      const facts = numbersOf(seed.answer ?? '').slice(0, 2);
      d.wizard({
        title: 'Add to test set',
        steps: ['Question'],
        finishL: 'Add',
        initial: { set: names[0]?.name ?? NEW_SET, newName: '', question: seed.question, expected: '', must_include: facts.join('\n'), must_not_include: '' },
        fields: (_step, v, set): FormField[] => [
          { type: 'select', k: 'set', label: 'Test set', opts: [...names.map((s) => s.name), NEW_SET] },
          ...(v.set === NEW_SET ? [{ type: 'text', k: 'newName', label: 'Name of the new test set', ph: 'Indicators QA' } as FormField] : []),
          { type: 'textarea', k: 'question', label: 'Question', rows: 3 },
          ...(seed.answer
            ? ([
                { type: 'kv', label: 'The agent’s answer (check it before using it)', rows: [['Answer', seed.answer.length > 600 ? seed.answer.slice(0, 600) + '…' : seed.answer]] },
                { type: 'button', label: 'Copy into reference answer', hint: 'Then correct it if it was wrong: future answers are judged against it.', click: () => set('expected', seed.answer ?? '') },
              ] as FormField[])
            : []),
          { type: 'textarea', k: 'expected', label: 'Reference answer (read by the AI judge)', rows: 4, ph: 'A full correct answer, as a sentence.' },
          { type: 'textarea', k: 'must_include', label: 'Key facts (checked word for word)', rows: 3, hint: 'One per line: the numbers or names a correct answer must contain. Suggested from the answer: keep only the right ones.' },
          { type: 'textarea', k: 'must_not_include', label: 'Must not include (optional)', rows: 2 },
        ],
        validate: () => '',
        finish: async (v) => {
          const c = {
            question: String(v.question ?? '').trim(),
            expected: String(v.expected ?? '').trim(),
            must_include: parseTerms(v.must_include),
            must_not_include: parseTerms(v.must_not_include),
            tags: [seed.source],
          };
          const problem = caseProblem(c);
          if (problem) return problem;
          try {
            if (v.set === NEW_SET) {
              const name = String(v.newName ?? '').trim();
              if (!name) return 'Enter a name for the new test set.';
              await createEvalSet(tenantId, { name, cases: [c] });
              d.toast(`Created test set ${name} with this question.`);
            } else {
              const s = names.find((x) => x.name === v.set);
              if (!s) return 'Pick a test set.';
              await addEvalCases(tenantId, s.id, [c]);
              d.toast(`Added to ${s.name}.`);
            }
          } catch (e) {
            return e instanceof Error ? e.message : String(e);
          }
          return '';
        },
      });
    },
    [tenantId, d],
  );
}
