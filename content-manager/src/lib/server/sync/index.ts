import { createClient } from '@supabase/supabase-js';
import { resolveAccountCredentials, fetchInstagramData, fetchFacebookData } from './meta-client';
import { persistSyncData } from './supabase-writer';
import type { SyncResult } from './types';

const inFlightSyncs = new Map<string, Promise<SyncResult>>();

export function getServerSupabase() {
  const url = process.env.SUPABASE_URL || process.env.PUBLIC_SUPABASE_URL || 'https://exkefrxudvgxymaulopu.supabase.co';
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY || process.env.PUBLIC_SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImV4a2Vmcnh1ZHZneHltYXVsb3B1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODc0MDM4MzIsImV4cCI6MjEwMjk3OTgzMn0.YIgapOjJ59LTZ8bJjp4hDTPph5yOas3jtRzLgGUKbGQ';

  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
}

export async function syncAccount(accountId = 'copiumbuilder', force = false): Promise<SyncResult> {
  const existingSync = inFlightSyncs.get(accountId);
  if (existingSync) return existingSync;

  const syncPromise = executeAccountSync(accountId, force);
  inFlightSyncs.set(accountId, syncPromise);

  try {
    return await syncPromise;
  } finally {
    inFlightSyncs.delete(accountId);
  }
}

function isTokenError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err || '');
  return (
    message.includes('Missing Meta Access Token') ||
    message.includes('OAuthException') ||
    message.includes('"code":190') ||
    message.includes('Error validating access token') ||
    message.includes('Session has expired') ||
    message.includes('Invalid OAuth access token') ||
    message.includes('permission(s) must be granted') ||
    message.includes('401 Unauthorized')
  );
}

async function executeAccountSync(accountId: string, force: boolean): Promise<SyncResult> {
  const supabase = getServerSupabase();

  if (!force) {
    const { data: snapshot } = await supabase
      .from('account_latest_snapshots')
      .select('updated_at, sync_error')
      .eq('account_id', accountId)
      .maybeSingle();

    if (snapshot?.updated_at && !snapshot?.sync_error) {
      const lastSyncTime = new Date(snapshot.updated_at).getTime();
      const oneHourMs = 60 * 60 * 1000;
      if (Date.now() - lastSyncTime < oneHourMs) {
        return {
          success: true,
          updated: false,
          reason: 'Data was fetched less than 1 hour ago',
          last_updated: snapshot.updated_at
        };
      }
    }
  }

  try {
    const { igAccountId, fbPageId, token } = await resolveAccountCredentials(supabase, accountId);

    const igDataPromise = fetchInstagramData(token, igAccountId);
    const fbDataPromise = fetchFacebookData(token, fbPageId).catch((err) => {
      console.warn(`[sync] Failed to fetch Facebook data for ${accountId}:`, err?.message || err);
      return {
        profile: { name: '', followers_count: 0 },
        insights: [],
        posts: []
      };
    });

    const [igData, fbData] = await Promise.all([igDataPromise, fbDataPromise]);

    await persistSyncData(supabase, accountId, {
      igProfile: igData.profile,
      fbProfile: fbData.profile,
      igInsights: igData.insights,
      fbInsights: fbData.insights,
      igMedia: igData.media,
      fbPosts: fbData.posts,
      mediaInsights: igData.mediaInsights
    });

    const nowIso = new Date().toISOString();
    return {
      success: true,
      updated: true,
      last_updated: nowIso
    };
  } catch (err: any) {
    const message = err?.message || 'Unknown sync error';
    const tokenError = isTokenError(err);

    if (tokenError) {
      try {
        await supabase.rpc('set_account_sync_error', {
          p_account_id: accountId,
          p_sync_error: {
            type: 'token_error',
            message,
            occurred_at: new Date().toISOString()
          }
        });
      } catch (rpcErr) {
        console.warn(`[sync] Failed to persist token error for ${accountId}:`, rpcErr);
      }
    }

    return {
      success: false,
      updated: false,
      tokenError,
      error: message
    };
  }
}
