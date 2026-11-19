import type { ReactNode } from 'react';
import type { supabase } from '../lib/supabase';

export type Client = NonNullable<typeof supabase>;
export type Result = { error: { message: string } | null };
export type Perform = (
  task: () => PromiseLike<Result>,
  success: string,
  form?: HTMLFormElement,
) => Promise<boolean>;
export const val = (f: FormData, k: string) => String(f.get(k) ?? '').trim();
export type Option = { value: string; label: string };

export function Field({
  label,
  name,
  type = 'text',
  required = true,
  min,
  max,
  step,
  placeholder,
  defaultValue,
}: {
  label: string;
  name: string;
  type?: string;
  required?: boolean;
  min?: string;
  max?: string;
  step?: string;
  placeholder?: string;
  defaultValue?: string;
}) {
  return (
    <label className="live-field">
      <span>{label}</span>
      <input {...{ name, type, required, min, max, step, placeholder, defaultValue }} />
    </label>
  );
}
export function Select({
  label,
  name,
  options,
  required = true,
  defaultValue,
}: {
  label: string;
  name: string;
  options: Option[];
  required?: boolean;
  defaultValue?: string;
}) {
  return (
    <label className="live-field">
      <span>{label}</span>
      <select aria-label={label} name={name} required={required} defaultValue={defaultValue ?? ''}>
        <option value="" disabled>
          Choose…
        </option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}
export function FixedRecord({name,label,value}: {name:string;label:string;value:string}) {
  return <><input type="hidden" name={name} value={value}/><p className="live-fixed-record">{label}</p></>;
}

export function WorkflowForm({
  perform,
  save,
  success,
  children,
}: {
  perform: Perform;
  save: (f: FormData, action: string) => PromiseLike<Result>;
  success: string;
  children: ReactNode;
}) {
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const f = new FormData(form);
        const action =
          ((event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null)?.value ?? '';
        void perform(() => save(f, action), success, form);
      }}
    >
      {children}
    </form>
  );
}
