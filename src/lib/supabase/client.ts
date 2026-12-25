import { createBrowserClient } from '@supabase/ssr';

function readConfiguredPublicEnv(value: string | undefined): string {
  return (value ?? '').trim();
}

export function isSupabaseBrowserConfigured(): boolean {
  const url = readConfiguredPublicEnv(process.env.NEXT_PUBLIC_SUPABASE_URL);
  const anonKey = readConfiguredPublicEnv(
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  );
  return url.length > 0 && anonKey.length > 0;
}

export function createSupabaseBrowserClient() {
  const supabaseUrl = readConfiguredPublicEnv(
    process.env.NEXT_PUBLIC_SUPABASE_URL
  );
  const supabaseAnonKey = readConfiguredPublicEnv(
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  );

  if (supabaseUrl.length === 0 || supabaseAnonKey.length === 0) {
    throw new Error(
      'Supabase browser client chưa được cấu hình (thiếu NEXT_PUBLIC_SUPABASE_URL hoặc NEXT_PUBLIC_SUPABASE_ANON_KEY).'
    );
  }

  return createBrowserClient(supabaseUrl, supabaseAnonKey);
}
