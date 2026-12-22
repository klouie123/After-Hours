import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';

declare const __AFTER_HOURS_SUPABASE_URL__: string | undefined;
declare const __AFTER_HOURS_SUPABASE_CLIENT_KEY__: string | undefined;

const mappedUrl =
  typeof __AFTER_HOURS_SUPABASE_URL__ === 'string' ? __AFTER_HOURS_SUPABASE_URL__ : '';
const mappedClientKey =
  typeof __AFTER_HOURS_SUPABASE_CLIENT_KEY__ === 'string'
    ? __AFTER_HOURS_SUPABASE_CLIENT_KEY__
    : '';

const supabaseUrl =
  (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() || mappedUrl.trim();
const supabaseClientKey =
  (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined)?.trim() ||
  (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() ||
  mappedClientKey.trim();

export const isSupabaseAuthConfigured = Boolean(supabaseUrl && supabaseClientKey);

export const supabase: SupabaseClient | null = isSupabaseAuthConfigured
  ? createClient(supabaseUrl, supabaseClientKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;

export async function getSupabaseAccessToken(): Promise<string | null> {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

export async function signInWithSupabaseGoogle(): Promise<void> {
  if (!supabase) {
    throw new Error(
      'Supabase Auth is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY (or VITE_SUPABASE_ANON_KEY).'
    );
  }
  const { error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: window.location.origin,
    },
  });
  if (error) throw error;
}

export async function signInWithSupabaseEmail(email: string, password: string): Promise<User | null> {
  if (!supabase) {
    throw new Error('Supabase Auth is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.');
  }
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return data.user;
}

export async function signUpWithSupabaseEmail(email: string, password: string): Promise<User | null> {
  if (!supabase) {
    throw new Error('Supabase Auth is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.');
  }
  const { data, error } = await supabase.auth.signUp({ email, password });
  if (error) throw error;
  return data.user;
}

export async function signOutSupabase(): Promise<void> {
  if (!supabase) return;
  await supabase.auth.signOut();
}
