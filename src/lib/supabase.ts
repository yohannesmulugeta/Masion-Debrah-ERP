import { createClient } from '@supabase/supabase-js';
import type { Database } from '../types/database.generated';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || '';
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || '';
export const reviewRequested = import.meta.env.VITE_WORKFLOW_REVIEW === 'isolated';
const loopback = (host: string) => ['localhost', '127.0.0.1', '[::1]'].includes(host);
export const isolatedReview = reviewRequested && loopback(window.location.hostname)
  && URL.canParse(supabaseUrl) && loopback(new URL(supabaseUrl).hostname);
export const workflowEnabled = isolatedReview || import.meta.env.VITE_WORKFLOW_RELEASE === 'enabled';
const isConfigured = Boolean((!reviewRequested || isolatedReview) &&
  supabaseUrl && supabaseAnonKey && !supabaseUrl.includes('your-project')
);

export const supabase = isConfigured 
  ? createClient<Database>(supabaseUrl, supabaseAnonKey)
  : null;

export const isLiveBackendAvailable = (): boolean => {
  return isConfigured && import.meta.env.VITE_ERP_MODE === 'live';
};
