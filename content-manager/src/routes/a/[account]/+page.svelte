<script lang="ts">
  import { onMount } from "svelte";
  import { invalidateAll } from "$app/navigation";
  import type { ContentItem } from "$lib/types/content";
  import type { PageData } from './$types';
  
  import ProfileHero from "$lib/components/analytics/ProfileHero.svelte";
  import AccountInsights from "$lib/components/analytics/AccountInsights.svelte";
  import Suggestions from "$lib/components/analytics/Suggestions.svelte";
  import TopicBullseye from "$lib/components/analytics/TopicBullseye.svelte";
  import ContentGrid from "$lib/components/analytics/ContentGrid.svelte";
  import CalendarSidebar from "$lib/components/analytics/CalendarSidebar.svelte";
  import HistoricalChart from "$lib/components/analytics/HistoricalChart.svelte";
  import BottomNav from "$lib/components/analytics/BottomNav.svelte";
  import AccountHeader from "$lib/components/analytics/AccountHeader.svelte";
  import PageNavAside from "$lib/components/analytics/PageNavAside.svelte";

  let { data }: { data: PageData } = $props();

  let postsData = $derived(data.postsData);
  let rawData = $derived(data.rawData);
  let bullseyeData = $derived(data.bullseyeData);
  let postAnalysisData = $derived(data.postAnalysisData);
  let postTranscripts = $derived(data.postTranscripts);
  let postAutomations = $derived(data.postAutomations);

  let posts = $derived(postsData as ContentItem[]);
  let isCalendarOpen = $state(false);
  let isSyncing = $state(false);
  let lastUpdated = $state<string | null>(null);
  let syncError = $state<{ type?: string; message?: string; occurred_at?: string } | null>(null);

  $effect(() => {
    lastUpdated = rawData?.last_updated || null;
  });

  $effect(() => {
    syncError = data.syncError || null;
  });

  async function triggerSync() {
    if (isSyncing) return;
    isSyncing = true;
    try {
      const res = await fetch("/api/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ account: data.account, force: false })
      });
      const result = await res.json();
      if (result.success && result.updated) {
        syncError = null;
        lastUpdated = result.last_updated;
        await invalidateAll();
      } else if (result.tokenError) {
        syncError = {
          type: 'token_error',
          message: result.error,
          occurred_at: new Date().toISOString()
        };
      }
    } catch {
    } finally {
      isSyncing = false;
    }
  }

  onMount(() => {
    if (!lastUpdated) {
      triggerSync();
      return;
    }
    const diffMs = Date.now() - new Date(lastUpdated).getTime();
    if (diffMs > 60 * 60 * 1000) {
      triggerSync();
    }
  });

  let isDataValid = $derived(rawData && !Array.isArray(rawData) && Object.keys(rawData).length > 0);
  
  let profileInfo = $derived(isDataValid && rawData.profile_info ? rawData.profile_info : {
    name: data.account || 'Account',
    profile_picture_url: `https://ui-avatars.com/api/?name=${encodeURIComponent(data.account || 'Account')}&background=random`,
    biography: '',
    username: data.account || 'Account',
    media_count: 0,
    followers_count: 0,
    id: 'unknown',
    website: '',
    follows_count: 0
  });

  let facebookProfileInfo = $derived(isDataValid && rawData.facebook_profile_info ? rawData.facebook_profile_info : {
    name: 'Facebook Page',
    followers_count: 0
  });

  let historicalStats = $derived(isDataValid && rawData.historical_stats ? rawData.historical_stats : []);
  let mediaPosts = $derived(isDataValid && rawData.media_posts ? rawData.media_posts : []);
  let facebookPosts = $derived(isDataValid && rawData.facebook_posts ? rawData.facebook_posts : []);
  let mediaInsights = $derived(isDataValid && rawData.media_insights ? rawData.media_insights : {});
  let latestStats = $derived(historicalStats.length > 0 ? historicalStats[historicalStats.length - 1] : undefined);
  
  let safeBullseyeData = $derived(Object.keys(bullseyeData).length > 0 && bullseyeData.rings ? bullseyeData : {
    rings: [
      { ring: 1, audience: "Audience 1", post_ids: [] },
      { ring: 2, audience: "Audience 2", post_ids: [] },
      { ring: 3, audience: "Audience 3", post_ids: [] },
      { ring: 4, audience: "Audience 4", post_ids: [] },
      { ring: 5, audience: "Audience 5", post_ids: [] }
    ]
  });
</script>

<CalendarSidebar bind:isOpen={isCalendarOpen} {posts} />

<div class="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 transition-colors">
  <AccountHeader
    title={profileInfo.name}
    {lastUpdated}
    {isSyncing}
    onOpenCalendar={() => isCalendarOpen = true}
  />

  <div class="max-w-[90rem] mx-auto px-3 sm:px-6 py-4 sm:py-8 flex items-start gap-8">
    <PageNavAside hasTrends={historicalStats.length > 0} />

    <main class="flex-1 min-w-0 pb-20 lg:pb-8">
      {#if syncError}
        <div
          role="alert"
          class="mb-6 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3.5 text-rose-900 dark:border-rose-500/30 dark:bg-rose-950/50 dark:text-rose-100"
        >
          <div class="flex items-start gap-3">
            <svg class="mt-0.5 h-5 w-5 shrink-0 text-rose-600 dark:text-rose-400" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
              <path fill-rule="evenodd" d="M8.485 2.495c.673-1.167 2.357-1.167 3.03 0l6.28 10.875c.673 1.167-.17 2.625-1.516 2.625H3.72c-1.347 0-2.189-1.458-1.515-2.625L8.485 2.495zM10 5a.75.75 0 01.75.75v3.5a.75.75 0 01-1.5 0v-3.5A.75.75 0 0110 5zm0 9a1 1 0 100-2 1 1 0 000 2z" clip-rule="evenodd" />
            </svg>
            <div class="min-w-0 flex-1 text-sm">
              <p class="font-semibold">Meta Access Token Invalid or Expired</p>
              <p class="mt-1 text-rose-800/90 dark:text-rose-200/90">
                Daily sync for <span class="font-mono font-medium">{data.account}</span> failed because the Meta access token is wrong, expired, or missing required permissions. Update the token to restore syncing and clear this notice.
              </p>
              {#if syncError.message}
                <p class="mt-1.5 break-words font-mono text-xs text-rose-700/80 dark:text-rose-300/80">
                  {syncError.message}
                </p>
              {/if}
            </div>
          </div>
        </div>
      {/if}

      <div id="profile" class="scroll-mt-20">
        <ProfileHero 
          igProfile={profileInfo} 
          fbProfile={facebookProfileInfo} 
          fbPostsCount={facebookPosts.length} 
        />
      </div>
      
      <div id="insights" class="scroll-mt-20">
        <AccountInsights 
          igProfile={profileInfo} 
          fbProfile={facebookProfileInfo} 
          todayStats={latestStats} 
        />
      </div>

      {#if historicalStats.length > 0}
        <div id="reach" class="scroll-mt-20">
          <HistoricalChart data={historicalStats} />
        </div>
      {/if}

      <div id="suggestions" class="scroll-mt-20">
        <Suggestions posts={mediaPosts} />
      </div>

      <div id="bullseye" class="scroll-mt-20">
        <TopicBullseye {mediaPosts} bullseyeData={safeBullseyeData} />
      </div>
      
      <div id="recent" class="scroll-mt-20">
        <ContentGrid posts={mediaPosts} {facebookPosts} {mediaInsights} {postAnalysisData} {postTranscripts} {postAutomations} />
      </div>
    </main>
  </div>

  <BottomNav />
</div>
