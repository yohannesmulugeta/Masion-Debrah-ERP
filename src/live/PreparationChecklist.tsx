import { useState } from 'react';
import { Field, WorkflowForm, val, type Client, type Perform } from './workflowForms';
import type { Tables } from '../types/database.generated';

const checks = {
  product: 'Correct product and SKU',
  quantity: 'Correct quantity',
  condition: 'Condition checked',
  packaging: 'Packed and protected',
};
export function PreparationChecks({
  confirmed,
  onChange,
}: {
  confirmed: Record<string, boolean>;
  onChange: (value: Record<string, boolean>) => void;
}) {
  return (
    <fieldset>
      <legend>Preparation checklist</legend>
      {Object.entries(checks).map(([key, label]) => (
        <label className="live-stock-plan" key={key}>
          <input
            type="checkbox"
            checked={confirmed[key] ?? false}
            onChange={(e) => onChange({ ...confirmed, [key]: e.target.checked })}
          />
          {label}
        </label>
      ))}
    </fieldset>
  );
}
export function PreparationChecklist({
  batch,
  client,
  perform,
  busy,
}: {
  batch: Tables<'erp_preparations'>;
  client: Client;
  perform: Perform;
  busy: boolean;
}) {
  const [confirmed, setConfirmed] = useState<Record<string, boolean>>({});
  const passed = Object.keys(checks).every((k) => confirmed[k]);
  return (
    <WorkflowForm
      perform={perform}
      success={passed ? 'Ready for dispatch.' : 'Preparation issue recorded. Review before release.'}
      save={(f) =>
        client.rpc('erp_check_and_pack', {
          p_id: batch.id,
          p_quantity: Number(val(f, 'quantity')),
          p_checks: confirmed,
          p_notes: val(f, 'notes'),
          p_reference: val(f, 'reference'),
        })
      }
    >
      <PreparationChecks confirmed={confirmed} onChange={setConfirmed} />
      <Field
        label="Prepared quantity"
        name="quantity"
        type="number"
        min={String(batch.quantity)}
        max={String(batch.quantity)}
        defaultValue={String(batch.quantity)}
      />
      <Field label={passed ? 'Notes (optional)' : 'Problem to review'} name="notes" required={!passed} />
      <Field label="Preparation reference (optional)" name="reference" required={false} />
      <button className="live-primary" disabled={busy}>
        {passed ? 'Ready for dispatch' : 'Record preparation issue'}
      </button>
    </WorkflowForm>
  );
}
