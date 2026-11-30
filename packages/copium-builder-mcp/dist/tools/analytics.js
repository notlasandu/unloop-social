import { supabase, getDefaultUser } from '../db.js';
export const analyticsTools = [
    {
        name: 'get_account_overview',
        description: 'Get profile details, follower counts, and account metadata across Instagram and Facebook.',
        inputSchema: {
            type: 'object',
            properties: {
                accountId: { type: 'string', description: 'Account ID or handle (defaults to active user account)' }
            }
        }
    },
    {
        name: 'get_historical_analytics',
        description: 'Fetch daily time-series analytics (reach, impressions, engagement, views, followers) across Instagram and Facebook.',
        inputSchema: {
            type: 'object',
            properties: {
                accountId: { type: 'string', description: 'Account ID (default: copiumbuilder)' },
                startDate: { type: 'string', description: 'Start date in YYYY-MM-DD format' },
                endDate: { type: 'string', description: 'End date in YYYY-MM-DD format' },
                limit: { type: 'number', description: 'Maximum days of historical data to retrieve (default: 30)' }
            }
        }
    },
    {
        name: 'get_top_posts',
        description: 'Retrieve published posts ranked by engagement, likes, comments, shares, reach, or views.',
        inputSchema: {
            type: 'object',
            properties: {
                accountId: { type: 'string', description: 'Account ID (default: copiumbuilder)' },
                sortBy: {
                    type: 'string',
                    enum: ['likes', 'comments', 'shares', 'reach', 'views'],
                    description: 'Metric to rank by (default: likes)'
                },
                limit: { type: 'number', description: 'Max number of posts to return (default: 10, max: 50)' }
            }
        }
    },
    {
        name: 'get_videos_for_analysis',
        description: 'Fast, single-call bundle for video analysis. Fetches posts with metrics (reach, views, likes, comments, shares, skip rate, avg watch time), linked comment-to-DM automations (trigger words, DM message, link), transcripts, and visual analysis in one parallel query.',
        inputSchema: {
            type: 'object',
            properties: {
                accountId: { type: 'string', description: 'Account ID (default: copiumbuilder)' },
                status: { type: 'string', enum: ['ALL', 'IDEA', 'DRAFT', 'READY', 'POSTED'], description: 'Filter by post status (default: POSTED)' },
                platform: { type: 'string', enum: ['all', 'instagram', 'facebook'], description: 'Filter by platform (default: all)' },
                postId: { type: 'string', description: 'Optional single post ID to fetch' },
                sortBy: { type: 'string', enum: ['date', 'views', 'reach', 'likes', 'comments', 'shares'], description: 'Sort order (default: date)' },
                includeTranscript: { type: 'boolean', description: 'Include full transcript text (default: true)' },
                limit: { type: 'number', description: 'Max videos to return (default: 20, max: 50)' }
            }
        }
    },
    {
        name: 'get_growth_summary',
        description: 'Calculate recent audience growth, reach momentum, and engagement rate deltas.',
        inputSchema: {
            type: 'object',
            properties: {
                accountId: { type: 'string', description: 'Account ID (default: copiumbuilder)' }
            }
        }
    }
];
export async function handleAnalyticsTools(name, args) {
    const accountId = args?.accountId || 'copiumbuilder';
    if (name === 'get_account_overview') {
        const user = await getDefaultUser();
        const { data: latestDaily } = await supabase
            .from('account_daily_analytics')
            .select('*')
            .eq('account_id', accountId)
            .order('date', { ascending: false })
            .limit(1)
            .maybeSingle();
        return {
            content: [
                {
                    type: 'text',
                    text: JSON.stringify({
                        user: {
                            id: user?.id,
                            username: user?.username,
                            page_id: user?.page_id,
                            business_account_id: user?.business_account_id,
                            ai_reply_enabled: user?.groq_auto_reply_enabled
                        },
                        latest_metrics: latestDaily || null
                    }, null, 2)
                }
            ]
        };
    }
    if (name === 'get_historical_analytics') {
        let query = supabase
            .from('account_daily_analytics')
            .select('*')
            .eq('account_id', accountId)
            .order('date', { ascending: true });
        if (args?.startDate) {
            query = query.gte('date', args.startDate);
        }
        if (args?.endDate) {
            query = query.lte('date', args.endDate);
        }
        const limit = Math.min(Number(args?.limit) || 30, 365);
        query = query.limit(limit);
        const { data, error } = await query;
        if (error)
            throw new Error(error.message);
        return {
            content: [
                {
                    type: 'text',
                    text: JSON.stringify({ count: data?.length || 0, historical_stats: data || [] }, null, 2)
                }
            ]
        };
    }
    if (name === 'get_top_posts') {
        const sortBy = args?.sortBy || 'likes';
        const limit = Math.min(Number(args?.limit) || 10, 50);
        if (sortBy === 'reach' || sortBy === 'views') {
            const { data, error } = await supabase
                .from('content_posts')
                .select('*')
                .eq('account_id', accountId)
                .eq('status', 'POSTED');
            if (error)
                throw new Error(error.message);
            const sorted = (data || [])
                .sort((a, b) => (b.metadata?.[sortBy] || 0) - (a.metadata?.[sortBy] || 0))
                .slice(0, limit);
            return {
                content: [
                    {
                        type: 'text',
                        text: JSON.stringify({ count: sorted.length, top_posts: sorted }, null, 2)
                    }
                ]
            };
        }
        const { data, error } = await supabase
            .from('content_posts')
            .select('*')
            .eq('account_id', accountId)
            .order(sortBy, { ascending: false })
            .limit(limit);
        if (error)
            throw new Error(error.message);
        return {
            content: [
                {
                    type: 'text',
                    text: JSON.stringify({ count: data?.length || 0, top_posts: data || [] }, null, 2)
                }
            ]
        };
    }
    if (name === 'get_videos_for_analysis') {
        const status = args?.status || 'POSTED';
        const platform = args?.platform || 'all';
        const sortBy = args?.sortBy || 'date';
        const includeTranscript = args?.includeTranscript !== false;
        const limit = Math.min(Number(args?.limit) || 20, 50);
        const postCols = includeTranscript
            ? 'id, account_id, title, status, scheduled_date, description, likes, comments, shares, metadata, transcript, created_at, updated_at'
            : 'id, account_id, title, status, scheduled_date, description, likes, comments, shares, metadata, created_at, updated_at';
        let postsQuery = supabase
            .from('content_posts')
            .select(postCols)
            .eq('account_id', accountId);
        if (args?.postId) {
            postsQuery = postsQuery.eq('id', args.postId);
        }
        else if (status !== 'ALL') {
            postsQuery = postsQuery.eq('status', status);
        }
        const [postsRes, autosRes, snapshotRes, strategyRes] = await Promise.all([
            postsQuery,
            supabase
                .from('automations')
                .select('id, name, trigger_source, trigger_value, response_content, specific_media_id, is_active'),
            supabase
                .from('account_latest_snapshots')
                .select('media_insights')
                .eq('account_id', accountId)
                .maybeSingle(),
            supabase
                .from('account_strategy')
                .select('post_analysis_data')
                .eq('account_id', accountId)
                .maybeSingle()
        ]);
        if (postsRes.error)
            throw new Error(postsRes.error.message);
        const autoByMediaId = new Map();
        for (const auto of autosRes.data || []) {
            const rawIds = auto.specific_media_id || '';
            for (const mediaId of rawIds.split(',').map((s) => s.trim()).filter(Boolean)) {
                const list = autoByMediaId.get(mediaId) || [];
                list.push({
                    id: auto.id,
                    name: auto.name,
                    trigger_source: auto.trigger_source,
                    trigger_words: auto.trigger_value,
                    message: auto.response_content?.message || null,
                    link_url: auto.response_content?.link_url || null,
                    link_title: auto.response_content?.link_title || null,
                    is_active: auto.is_active
                });
                autoByMediaId.set(mediaId, list);
            }
        }
        const mediaInsights = snapshotRes.data?.media_insights || {};
        const postAnalysis = strategyRes.data?.post_analysis_data || {};
        const getInsightVal = (postId, metricName) => {
            const item = (mediaInsights[postId] || []).find((i) => i.name === metricName);
            return item?.values?.[0]?.value ?? item?.total_value?.value;
        };
        let videos = (postsRes.data || []).map((p) => {
            const meta = p.metadata || {};
            const postPlatform = meta.platform || 'unknown';
            const skipRate = getInsightVal(p.id, 'reels_skip_rate');
            const avgWatchMs = getInsightVal(p.id, 'ig_reels_avg_watch_time');
            const savedCount = getInsightVal(p.id, 'saved');
            const reach = meta.reach ?? getInsightVal(p.id, 'reach') ?? 0;
            const views = meta.views ?? getInsightVal(p.id, 'views') ?? 0;
            const shares = p.shares ?? meta.shares ?? getInsightVal(p.id, 'shares') ?? 0;
            const entry = {
                id: p.id,
                platform: postPlatform,
                status: p.status,
                title: p.title,
                caption: p.description || '',
                published_at: p.scheduled_date || p.created_at,
                permalink: meta.permalink || null,
                metrics: {
                    likes: p.likes || 0,
                    comments: p.comments || 0,
                    shares,
                    saved: typeof savedCount === 'number' ? savedCount : undefined,
                    reach,
                    views,
                    skip_rate: typeof skipRate === 'number' ? skipRate : undefined,
                    avg_watch_time_sec: typeof avgWatchMs === 'number' ? Math.round(avgWatchMs / 1000) : undefined
                },
                automations: autoByMediaId.get(p.id) || [],
                visual_analysis: postAnalysis[p.id] || null
            };
            if (includeTranscript) {
                entry.transcript = p.transcript || null;
            }
            return entry;
        });
        if (platform !== 'all') {
            videos = videos.filter((v) => v.platform === platform);
        }
        videos.sort((a, b) => {
            if (sortBy === 'date') {
                return new Date(b.published_at || 0).getTime() - new Date(a.published_at || 0).getTime();
            }
            return (b.metrics?.[sortBy] || 0) - (a.metrics?.[sortBy] || 0);
        });
        const sliced = videos.slice(0, limit);
        return {
            content: [
                {
                    type: 'text',
                    text: JSON.stringify({ count: sliced.length, total_matched: videos.length, videos: sliced }, null, 2)
                }
            ]
        };
    }
    if (name === 'get_growth_summary') {
        const { data, error } = await supabase
            .from('account_daily_analytics')
            .select('date, reach, engaged, views, followers')
            .eq('account_id', accountId)
            .order('date', { ascending: false })
            .limit(14);
        if (error)
            throw new Error(error.message);
        const records = data || [];
        const latest = records[0];
        const previous = records[1];
        const summary = {
            current_date: latest?.date || null,
            current_followers: latest?.followers || 0,
            follower_growth_24h: latest && previous ? (latest.followers || 0) - (previous.followers || 0) : 0,
            current_reach_24h: latest?.reach || 0,
            reach_delta_24h: latest && previous ? (latest.reach || 0) - (previous.reach || 0) : 0,
            total_days_recorded: records.length
        };
        return {
            content: [
                {
                    type: 'text',
                    text: JSON.stringify(summary, null, 2)
                }
            ]
        };
    }
    throw new Error(`Unknown analytics tool: ${name}`);
}
