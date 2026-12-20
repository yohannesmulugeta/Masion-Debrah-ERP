import type { Tables } from '../types/database.generated';
import { workflowEnabled, supabase } from '../lib/supabase';
export { isolatedReview, workflowEnabled } from '../lib/supabase';

export type WorkflowData = {
  quotes: Tables<'erp_quotations'>[];
  quoteLines: Tables<'erp_quote_lines'>[];
  requests: Tables<'erp_transfer_requests'>[];
  batches: Tables<'erp_preparations'>[];
  audit: Tables<'audit_events'>[];
  issues: Tables<'erp_workflow_issues'>[];
};
export const emptyWorkflow: WorkflowData = {
  quotes: [],
  quoteLines: [],
  requests: [],
  batches: [],
  audit: [],
  issues: [],
};

type Page<T> = { data: T[] | null; error: { message: string } | null };
export async function allRows<T>(page: (from: number, to: number) => PromiseLike<Page<T>>): Promise<Page<T>> {
  const rows: T[] = [];
  const size = 500;
  for (let start = 0; ; start += size) {
    const result = await page(start, start + size - 1);
    if (result.error) return result;
    rows.push(...(result.data ?? []));
    if ((result.data?.length ?? 0) < size) return { data: rows, error: null };
  }
}

export async function readWorkflow(): Promise<WorkflowData> {
  const client = supabase;
  if (!client || !workflowEnabled) return emptyWorkflow;
  const [quotes, quoteLines, requests, batches, audit, issues] = await Promise.all([
    allRows((a, b) =>
      client
        .from('erp_quotations')
        .select('*')
        .order('created_at', { ascending: false })
        .order('id')
        .range(a, b),
    ),
    allRows((a, b) => client.from('erp_quote_lines').select('*').order('id').range(a, b)),
    allRows((a, b) =>
      client
        .from('erp_transfer_requests')
        .select('*')
        .order('created_at', { ascending: false })
        .order('id')
        .range(a, b),
    ),
    allRows((a, b) =>
      client
        .from('erp_preparations')
        .select('*')
        .order('created_at', { ascending: false })
        .order('id')
        .range(a, b),
    ),
    allRows((a, b) => client.from('audit_events').select('*').order('created_at').order('id').range(a, b)),
    allRows((a, b) =>
      client
        .from('erp_workflow_issues')
        .select('*')
        .order('created_at', { ascending: false })
        .order('id')
        .range(a, b),
    ),
  ]);
  if ([quotes, quoteLines, requests, batches, audit, issues].some((r) => r.error))
    throw new Error('Could not load workflow records. Check the backend connection and refresh.');
  return {
    quotes: quotes.data ?? [],
    quoteLines: quoteLines.data ?? [],
    requests: requests.data ?? [],
    batches: batches.data ?? [],
    audit: audit.data ?? [],
    issues: issues.data ?? [],
  };
}
