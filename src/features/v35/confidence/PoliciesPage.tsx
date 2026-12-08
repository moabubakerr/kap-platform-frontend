import { useCrumbs } from '@/app/shell/crumbs';
import type { FormField, FormValues } from '@/engine/dialogs';
import { ScreenView } from '@/engine/ScreenView';
import { recordAudit } from '@/v35/data/audit';
import type { TenantKey } from '@/v35/iam';
import { deletePolicy, POLICY_CATEGORIES, policiesOf, policyStore, savePolicy, setPolicyStatus, validatePolicy, type Policy } from '@/v35/data/policies';
import { useAfBase } from '../tools/useTools';
import { policiesScreen, type PolicyActions } from './build';

const policyFields = (p?: Policy): FormField[] => [
  { k: 'name', label: 'Policy name', type: 'text', val: p?.name ?? '', ph: 'e.g. Grounded answers' },
  { k: 'category', label: 'Category', type: 'select', opts: [...POLICY_CATEGORIES], val: p?.category ?? POLICY_CATEGORIES[0] },
  { k: 'text', label: 'Instruction for agents', type: 'textarea', rows: 5, val: p?.text ?? '', ph: 'What every agent that uses this policy must do or never do', hint: 'Added to agent system prompts as written.' },
  { k: 'status', label: 'Status', type: 'select', opts: ['Active', 'Draft'], val: p?.status ?? 'Active', labels: { Active: 'Active: offered in the prompt builder', Draft: 'Draft: not offered yet' } },
];

/**
 * AI Governance · Policy Library (route /policies): tenant policies that the
 * agent prompt builder offers as blocks and adds through its templates.
 */
export default function PoliciesPage() {
  const b = useAfBase();
  const pd = policyStore.use();
  useCrumbs([]);
  const key = b.key ?? '';
  const isDefault = key === 'default';
  const policies = policiesOf(key, pd);
  const may = !isDefault && (b.access.can('tenant:configure', 'tenant') || b.access.can('agent:oversee', 'agent'));
  const audit = (action: string, res: string) => recordAudit({ who: b.access.uid, action, res, tenants: [key as TenantKey], lvl: 'tenant', area: 'AI Governance' });

  const acts: PolicyActions | null = may
    ? {
        create: () =>
          b.d.form('Create policy', policyFields(), 'Create policy', (v: FormValues) => {
            const e = validatePolicy(key, v);
            if (e) return e;
            savePolicy(key, v as never, b.access.uid);
            audit('Created policy', v.name);
            b.d.toast(`Policy ${String(v.name).trim()} created.`);
            return '';
          }),
        edit: (p) =>
          b.d.form('Edit policy · ' + p.name, policyFields(p), 'Save changes', (v: FormValues) => {
            const e = validatePolicy(key, v, p.id);
            if (e) return e;
            savePolicy(key, v as never, b.access.uid, p.id);
            audit('Changed policy', p.name);
            b.d.toast(`Policy ${p.name} saved. Agents that use it keep their current prompt until it is saved again.`);
            return '';
          }),
        toggle: (p) => {
          const next = p.status === 'Active' ? 'Draft' : 'Active';
          setPolicyStatus(key, p.id, next, b.access.uid);
          audit(next === 'Active' ? 'Activated policy' : 'Set policy to draft', p.name);
          b.d.toast(next === 'Active' ? `${p.name} is offered in the prompt builder.` : `${p.name} is a draft and no longer offered.`);
        },
        remove: (p) =>
          b.d.confirm(`Delete ${p.name}?`, 'It is no longer offered in the prompt builder. Agents whose prompt already includes it keep the text until their prompt is saved again.', [], 'Delete policy', () => {
            deletePolicy(key, p.id);
            audit('Deleted policy', p.name);
            b.d.toast(`Policy ${p.name} deleted.`);
          }),
      }
    : null;

  return <ScreenView model={policiesScreen(b.tn, isDefault, policies, acts)} />;
}
