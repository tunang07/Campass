import { createBrowserClient } from '@supabase/ssr';

function readNonEmptyEnv(value: string | undefined, fallback: string): string {
  const trimmed = (value ?? '').trim();
  return trimmed.length > 0 ? trimmed : fallback;
}

export function createSupabaseBrowserClient() {
  const supabaseUrl = readNonEmptyEnv(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    'https://campass-demo.supabase.co'
  );
  const supabaseAnonKey = readNonEmptyEnv(
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.campass-local-dev-anon-key'
  );

  return createBrowserClient(supabaseUrl, supabaseAnonKey);
}
