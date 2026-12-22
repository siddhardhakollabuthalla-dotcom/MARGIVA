import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseKey =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  import.meta.env.VITE_SUPABASE_ANON_KEY;

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseKey);

/**
 * Browser Supabase client for FleetOpt (React + Vite).
 * Note: Core routing/optimization/emergency recovery transactions continue
 * through the FastAPI backend; this client enables optional Supabase Auth,
 * Realtime, Storage, or direct RLS-protected queries.
 */
export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseKey)
  : null;
