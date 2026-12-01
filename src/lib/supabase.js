// Server-only Supabase Storage administration. Never import from browser code.
import { createClient } from '@supabase/supabase-js';

let client;

function getSupabaseClient() {
  const url = process.env.SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRoleKey) {
    throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required for server Storage operations.');
  }
  if (!client) {
    client = createClient(url, serviceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });
  }
  return client;
}

function getBucketName() {
  return process.env.SUPABASE_STORAGE_BUCKET || 'erp-documents';
}

export async function ensureSupabaseStorageBucket() {
  const storage = getSupabaseClient().storage;
  const bucketName = getBucketName();
  const listed = await storage.listBuckets();
  if (listed.error) throw listed.error;

  const existingBucket = listed.data.find((bucket) => bucket.name === bucketName);
  if (!existingBucket) {
    const created = await storage.createBucket(bucketName, { public: false });
    if (created.error && String(created.error.statusCode) !== '409') {
      throw created.error;
    }
    if (created.error) {
      const refreshed = await storage.listBuckets();
      if (refreshed.error) throw refreshed.error;
      const racedBucket = refreshed.data.find((bucket) => bucket.name === bucketName);
      if (!racedBucket) throw created.error;
      if (racedBucket.public) {
        const updated = await storage.updateBucket(bucketName, { public: false });
        if (updated.error) throw updated.error;
      }
    }
    return;
  }

  if (existingBucket.public) {
    const updated = await storage.updateBucket(bucketName, { public: false });
    if (updated.error) throw updated.error;
  }
}

export async function checkSupabaseStorage() {
  try {
    const { error } = await getSupabaseClient()
      .storage
      .from(getBucketName())
      .list('', { limit: 1 });
    if (error) throw error;
    return { connected: true };
  } catch (error) {
    console.error(JSON.stringify({
      level: 'error',
      event: 'storage.health_check_failed',
      message: error instanceof Error ? error.message : String(error),
    }));
    return { connected: false };
  }
}

export async function uploadBomFile(storagePath, contents, contentType) {
  const { data, error } = await getSupabaseClient()
    .storage
    .from(getBucketName())
    .upload(storagePath, contents, {
      contentType,
      upsert: false,
    });
  if (error) throw error;
  return data;
}

export async function deleteBomFile(storagePath) {
  const { error } = await getSupabaseClient()
    .storage
    .from(getBucketName())
    .remove([storagePath]);
  if (error) throw error;
}
