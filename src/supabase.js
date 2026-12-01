import { createClient } from '@supabase/supabase-js';

const storageKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;
const supabase = process.env.SUPABASE_URL && storageKey
  ? createClient(process.env.SUPABASE_URL, storageKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    })
  : null;

export default supabase;

export async function checkSupabaseStorage() {
  const bucketName = process.env.SUPABASE_STORAGE_BUCKET || 'erp-documents';
  if (!supabase) {
    return { connected: false, error: 'Supabase Storage credentials are not configured.' };
  }

  const { error } = await supabase.storage.from(bucketName).list('', { limit: 1 });
  if (error) {
    console.error(JSON.stringify({
      level: 'error',
      event: 'storage.health_check_failed',
      message: error.message,
    }));
    return { connected: false, error: 'Supabase Storage is unavailable or not authorized.' };
  }

  return { connected: true };
}
