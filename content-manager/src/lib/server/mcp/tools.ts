import { supabase, getDefaultUser } from './supabase.js';

export const allTools = [
	{
		name: 'get_account_overview',
		description:
			'Get profile details, follower counts, and account metadata across Instagram and Facebook.',
		inputSchema: {
			type: 'object',
			properties: {
				accountId: { type: 'string', description: 'Account ID or handle (defaults to copiumbuilder)' }
			}
		}
	},
	{
		name: 'get_historical_analytics',
		description:
			'Fetch daily time-series analytics (reach, impressions, engagement, views, followers) across Instagram and Facebook.',
		inputSchema: {
			type: 'object',
			properties: {
				accountId: { type: 'string' },
				startDate: { type: 'string', description: 'YYYY-MM-DD' },
				endDate: { type: 'string', description: 'YYYY-MM-DD' },
				limit: { type: 'number', description: 'Max days (default: 30)' }
			}
		}
	},
	{
		name: 'get_top_posts',
		description: 'Retrieve published posts ranked by engagement, likes, comments, shares, reach, or views.',
		inputSchema: {
			type: 'object',
			properties: {
				accountId: { type: 'string' },
				sortBy: { type: 'string', enum: ['likes', 'comments', 'shares', 'reach', 'views'] },
				limit: { type: 'number', description: 'Max posts (default: 10, max: 50)' }
			}
		}
	},
	{
		name: 'get_videos_for_analysis',
		description:
			'Fast, single-call bundle for video analysis. Fetches posts with metrics, automations, transcripts, and visual analysis in one parallel query.',
		inputSchema: {
			type: 'object',
			properties: {
				accountId: { type: 'string' },
				status: { type: 'string', enum: ['ALL', 'IDEA', 'DRAFT', 'READY', 'POSTED'] },
				platform: { type: 'string', enum: ['all', 'instagram', 'facebook'] },
				postId: { type: 'string' },
				sortBy: { type: 'string', enum: ['date', 'views', 'reach', 'likes', 'comments', 'shares'] },
				includeTranscript: { type: 'boolean' },
				limit: { type: 'number', description: 'Max videos (default: 20, max: 50)' }
			}
		}
	},
	{
		name: 'get_growth_summary',
		description: 'Calculate recent audience growth, reach momentum, and engagement rate deltas.',
		inputSchema: {
			type: 'object',
			properties: { accountId: { type: 'string' } }
		}
	},
	{
		name: 'list_automations',
		description:
			'List all automated comment-to-DM, story reply, and direct message keyword rules with full details.',
		inputSchema: {
			type: 'object',
			properties: {
				triggerSource: { type: 'string', enum: ['all', 'comment', 'dm', 'story'] },
				activeOnly: { type: 'boolean' },
				search: { type: 'string' }
			}
		}
	},
	{
		name: 'get_automation',
		description: 'Get full details of a single automation rule by its UUID.',
		inputSchema: {
			type: 'object',
			properties: { automationId: { type: 'string' } },
			required: ['automationId']
		}
	},
	{
		name: 'create_automation',
		description: 'Create a new automated reply workflow for post comments, direct messages, or stories.',
		inputSchema: {
			type: 'object',
			properties: {
				name: { type: 'string' },
				triggerSource: { type: 'string', enum: ['comment', 'dm', 'story'] },
				triggerType: { type: 'string', enum: ['keyword', 'reply_all'] },
				triggerValue: { type: 'string' },
				responseMessage: { type: 'string' },
				linkUrl: { type: 'string' },
				linkTitle: { type: 'string' },
				publicReplies: { type: 'array', items: { type: 'string' } },
				checkFollow: { type: 'boolean' },
				replyMode: { type: 'string', enum: ['dm_only', 'both', 'public_only'] }
			},
			required: ['name', 'triggerSource', 'triggerValue', 'responseMessage']
		}
	},
	{
		name: 'update_automation',
		description: 'Edit an existing automation rule (partial update).',
		inputSchema: {
			type: 'object',
			properties: {
				automationId: { type: 'string' },
				name: { type: 'string' },
				triggerSource: { type: 'string', enum: ['comment', 'dm', 'story'] },
				triggerType: { type: 'string', enum: ['keyword', 'reply_all'] },
				triggerValue: { type: 'string' },
				responseMessage: { type: 'string' },
				linkUrl: { type: 'string' },
				linkTitle: { type: 'string' },
				publicReplies: { type: 'array', items: { type: 'string' } },
				checkFollow: { type: 'boolean' },
				replyMode: { type: 'string', enum: ['dm_only', 'both', 'public_only'] },
				specificMediaId: { type: 'string' },
				isActive: { type: 'boolean' }
			},
			required: ['automationId']
		}
	},
	{
		name: 'toggle_automation',
		description: 'Activate or pause an existing automation rule.',
		inputSchema: {
			type: 'object',
			properties: {
				automationId: { type: 'string' },
				isActive: { type: 'boolean' }
			},
			required: ['automationId', 'isActive']
		}
	},
	{
		name: 'delete_automation',
		description: 'Permanently remove an automation rule.',
		inputSchema: {
			type: 'object',
			properties: { automationId: { type: 'string' } },
			required: ['automationId']
		}
	},
	{
		name: 'get_assistant_settings',
		description: 'Get current AI Assistant configuration.',
		inputSchema: { type: 'object', properties: {} }
	},
	{
		name: 'update_assistant_settings',
		description: 'Update the AI Assistant system prompt context or toggle auto-reply.',
		inputSchema: {
			type: 'object',
			properties: {
				enabled: { type: 'boolean' },
				contextPrompt: { type: 'string' }
			}
		}
	},
	{
		name: 'list_ice_breakers',
		description: 'List Instagram FAQ ice-breaker prompt questions.',
		inputSchema: { type: 'object', properties: {} }
	},
	{
		name: 'create_ice_breaker',
		description: 'Create an ice-breaker question and automated response.',
		inputSchema: {
			type: 'object',
			properties: {
				question: { type: 'string', description: 'Max 80 chars' },
				response: { type: 'string' }
			},
			required: ['question', 'response']
		}
	},
	{
		name: 'delete_ice_breaker',
		description: 'Delete an ice-breaker question.',
		inputSchema: {
			type: 'object',
			properties: { iceBreakerId: { type: 'string' } },
			required: ['iceBreakerId']
		}
	},
	{
		name: 'list_content_pipeline',
		description: 'List all content posts in the pipeline with metrics and captions.',
		inputSchema: {
			type: 'object',
			properties: {
				accountId: { type: 'string' },
				status: { type: 'string', enum: ['ALL', 'IDEA', 'DRAFT', 'READY', 'POSTED'] }
			}
		}
	},
	{
		name: 'create_or_update_content_post',
		description: 'Add a new post idea/draft or update an existing post.',
		inputSchema: {
			type: 'object',
			properties: {
				id: { type: 'string' },
				accountId: { type: 'string' },
				title: { type: 'string' },
				status: { type: 'string', enum: ['IDEA', 'DRAFT', 'READY', 'POSTED'] },
				description: { type: 'string' },
				scheduledDate: { type: 'string' },
				thumbnail: { type: 'string' },
				transcript: { type: 'string' }
			},
			required: ['title']
		}
	},
	{
		name: 'update_post_transcript',
		description: 'Save or update the transcript for one or more existing content posts.',
		inputSchema: {
			type: 'object',
			properties: {
				accountId: { type: 'string' },
				postId: { type: 'string' },
				postIds: { type: 'array', items: { type: 'string' } },
				transcript: { type: 'string' }
			},
			required: ['transcript']
		}
	},
	{
		name: 'delete_content_post',
		description: 'Remove a post from the content pipeline.',
		inputSchema: {
			type: 'object',
			properties: { postId: { type: 'string' } },
			required: ['postId']
		}
	},
	{
		name: 'get_topic_bullseye',
		description: 'Fetch the 5-Ring Topic Bullseye audience targeting model.',
		inputSchema: {
			type: 'object',
			properties: { accountId: { type: 'string' } }
		}
	},
	{
		name: 'update_topic_bullseye',
		description: 'Update the 5-Ring Topic Bullseye audience descriptions and mapped post IDs.',
		inputSchema: {
			type: 'object',
			properties: {
				accountId: { type: 'string' },
				rings: {
					type: 'array',
					items: {
						type: 'object',
						properties: {
							ring: { type: 'number' },
							audience: { type: 'string' },
							post_ids: { type: 'array', items: { type: 'string' } }
						},
						required: ['ring', 'audience']
					}
				}
			},
			required: ['rings']
		}
	},
	{
		name: 'get_post_analysis',
		description: 'Get deep content performance learnings, top hooks, and conversion takeaways.',
		inputSchema: {
			type: 'object',
			properties: { accountId: { type: 'string' } }
		}
	},
	{
		name: 'update_post_analysis',
		description: 'Save new content takeaways, key learnings, or format metrics.',
		inputSchema: {
			type: 'object',
			properties: {
				accountId: { type: 'string' },
				summary: { type: 'object' }
			},
			required: ['summary']
		}
	},
	{
		name: 'list_conversations',
		description: 'List active DM conversations across Instagram Direct and Facebook Messenger.',
		inputSchema: {
			type: 'object',
			properties: {
				platform: { type: 'string', enum: ['all', 'instagram', 'facebook'] },
				limit: { type: 'number' }
			}
		}
	},
	{
		name: 'get_conversation_messages',
		description: 'Get full message thread history for a specific conversation ID.',
		inputSchema: {
			type: 'object',
			properties: {
				conversationId: { type: 'string' },
				limit: { type: 'number' }
			},
			required: ['conversationId']
		}
	},
	{
		name: 'send_direct_message',
		description: 'Send a direct message reply to an Instagram or Facebook contact.',
		inputSchema: {
			type: 'object',
			properties: {
				conversationId: { type: 'string' },
				message: { type: 'string' },
				linkUrl: { type: 'string' },
				linkTitle: { type: 'string' }
			},
			required: ['conversationId', 'message']
		}
	},
	{
		name: 'search_inbox',
		description: 'Search messages across threads for customer objections, questions, or keywords.',
		inputSchema: {
			type: 'object',
			properties: {
				query: { type: 'string' },
				platform: { type: 'string', enum: ['all', 'instagram', 'facebook'] },
				limit: { type: 'number' }
			},
			required: ['query']
		}
	},
	{
		name: 'list_post_comments',
		description: 'List recent comments on Instagram and Facebook posts/reels.',
		inputSchema: {
			type: 'object',
			properties: {
				platform: { type: 'string', enum: ['all', 'instagram', 'facebook'] },
				postId: { type: 'string' },
				limit: { type: 'number' }
			}
		}
	},
	{
		name: 'reply_to_comment',
		description: 'Post a public reply to a comment on an Instagram or Facebook post.',
		inputSchema: {
			type: 'object',
			properties: {
				commentId: { type: 'string' },
				message: { type: 'string', description: 'Max 300 chars' }
			},
			required: ['commentId', 'message']
		}
	}
];

function validateMetaLimits(message: string, linkUrl?: string, linkTitle?: string) {
	if (!message) throw new Error('Guardrail: responseMessage cannot be empty.');
	if (linkUrl) {
		if (!linkUrl.startsWith('http://') && !linkUrl.startsWith('https://'))
			throw new Error('Guardrail: linkUrl must start with http:// or https://');
		if (message.length > 640)
			throw new Error(`Guardrail: Message (${message.length} chars) exceeds 640 char limit for Button Templates.`);
		if (linkTitle && linkTitle.length > 20)
			throw new Error(`Guardrail: Button label '${linkTitle}' exceeds 20 char limit.`);
	} else if (message.length > 1000) {
		throw new Error(`Guardrail: Message (${message.length} chars) exceeds 1000 char limit.`);
	}
}

export async function handleTool(name: string, args: any): Promise<any> {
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
		return ok({ user: { id: user?.id, username: user?.username, page_id: user?.page_id, business_account_id: user?.business_account_id, ai_reply_enabled: user?.groq_auto_reply_enabled }, latest_metrics: latestDaily || null });
	}

	if (name === 'get_historical_analytics') {
		let q = supabase.from('account_daily_analytics').select('*').eq('account_id', accountId).order('date', { ascending: true });
		if (args?.startDate) q = q.gte('date', args.startDate);
		if (args?.endDate) q = q.lte('date', args.endDate);
		q = q.limit(Math.min(Number(args?.limit) || 30, 365));
		const { data, error } = await q;
		if (error) throw new Error(error.message);
		return ok({ count: data?.length || 0, historical_stats: data || [] });
	}

	if (name === 'get_top_posts') {
		const sortBy = args?.sortBy || 'likes';
		const limit = Math.min(Number(args?.limit) || 10, 50);
		if (sortBy === 'reach' || sortBy === 'views') {
			const { data, error } = await supabase.from('content_posts').select('*').eq('account_id', accountId).eq('status', 'POSTED');
			if (error) throw new Error(error.message);
			const sorted = (data || []).sort((a: any, b: any) => (b.metadata?.[sortBy] || 0) - (a.metadata?.[sortBy] || 0)).slice(0, limit);
			return ok({ count: sorted.length, top_posts: sorted });
		}
		const { data, error } = await supabase.from('content_posts').select('*').eq('account_id', accountId).order(sortBy, { ascending: false }).limit(limit);
		if (error) throw new Error(error.message);
		return ok({ count: data?.length || 0, top_posts: data || [] });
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
		let postsQ = supabase.from('content_posts').select(postCols).eq('account_id', accountId);
		if (args?.postId) postsQ = postsQ.eq('id', args.postId);
		else if (status !== 'ALL') postsQ = postsQ.eq('status', status);
		const [postsRes, autosRes, snapshotRes, strategyRes] = await Promise.all([
			postsQ,
			supabase.from('automations').select('id, name, trigger_source, trigger_value, response_content, specific_media_id, is_active'),
			supabase.from('account_latest_snapshots').select('media_insights').eq('account_id', accountId).maybeSingle(),
			supabase.from('account_strategy').select('post_analysis_data').eq('account_id', accountId).maybeSingle()
		]);
		if (postsRes.error) throw new Error(postsRes.error.message);
		const autoByMediaId = new Map<string, any[]>();
		for (const auto of autosRes.data || []) {
			for (const mediaId of (auto.specific_media_id || '').split(',').map((s: string) => s.trim()).filter(Boolean)) {
				const list = autoByMediaId.get(mediaId) || [];
				list.push({ id: auto.id, name: auto.name, trigger_source: auto.trigger_source, trigger_words: auto.trigger_value, message: auto.response_content?.message || null, link_url: auto.response_content?.link_url || null, link_title: auto.response_content?.link_title || null, is_active: auto.is_active });
				autoByMediaId.set(mediaId, list);
			}
		}
		const mediaInsights: Record<string, any[]> = snapshotRes.data?.media_insights || {};
		const postAnalysis: Record<string, string> = strategyRes.data?.post_analysis_data || {};
		const getVal = (postId: string, metric: string) => { const item = (mediaInsights[postId] || []).find((i: any) => i.name === metric); return item?.values?.[0]?.value ?? item?.total_value?.value; };
		let videos = (postsRes.data || []).map((p: any) => {
			const meta = p.metadata || {};
			const entry: Record<string, any> = { id: p.id, platform: meta.platform || 'unknown', status: p.status, title: p.title, caption: p.description || '', published_at: p.scheduled_date || p.created_at, permalink: meta.permalink || null, metrics: { likes: p.likes || 0, comments: p.comments || 0, shares: p.shares ?? meta.shares ?? getVal(p.id, 'shares') ?? 0, saved: getVal(p.id, 'saved'), reach: meta.reach ?? getVal(p.id, 'reach') ?? 0, views: meta.views ?? getVal(p.id, 'views') ?? 0, skip_rate: getVal(p.id, 'reels_skip_rate'), avg_watch_time_sec: typeof getVal(p.id, 'ig_reels_avg_watch_time') === 'number' ? Math.round(getVal(p.id, 'ig_reels_avg_watch_time') / 1000) : undefined }, automations: autoByMediaId.get(p.id) || [], visual_analysis: postAnalysis[p.id] || null };
			if (includeTranscript) entry.transcript = p.transcript || null;
			return entry;
		});
		if (platform !== 'all') videos = videos.filter((v: any) => v.platform === platform);
		videos.sort((a: any, b: any) => sortBy === 'date' ? new Date(b.published_at || 0).getTime() - new Date(a.published_at || 0).getTime() : (b.metrics?.[sortBy] || 0) - (a.metrics?.[sortBy] || 0));
		const sliced = videos.slice(0, limit);
		return ok({ count: sliced.length, total_matched: videos.length, videos: sliced });
	}

	if (name === 'get_growth_summary') {
		const { data, error } = await supabase.from('account_daily_analytics').select('date, reach, engaged, views, followers').eq('account_id', accountId).order('date', { ascending: false }).limit(14);
		if (error) throw new Error(error.message);
		const [latest, previous] = data || [];
		return ok({ current_date: latest?.date || null, current_followers: latest?.followers || 0, follower_growth_24h: latest && previous ? (latest.followers || 0) - (previous.followers || 0) : 0, current_reach_24h: latest?.reach || 0, reach_delta_24h: latest && previous ? (latest.reach || 0) - (previous.reach || 0) : 0, total_days_recorded: (data || []).length });
	}

	if (name === 'list_automations' || name === 'get_automation' || name === 'create_automation' || name === 'update_automation' || name === 'toggle_automation' || name === 'delete_automation' || name === 'get_assistant_settings' || name === 'update_assistant_settings' || name === 'list_ice_breakers' || name === 'create_ice_breaker' || name === 'delete_ice_breaker') {
		return handleAutomationTool(name, args);
	}

	if (name === 'list_content_pipeline' || name === 'create_or_update_content_post' || name === 'update_post_transcript' || name === 'delete_content_post' || name === 'get_topic_bullseye' || name === 'update_topic_bullseye' || name === 'get_post_analysis' || name === 'update_post_analysis') {
		return handleContentTool(name, args, accountId);
	}

	if (name === 'list_conversations' || name === 'get_conversation_messages' || name === 'send_direct_message' || name === 'search_inbox' || name === 'list_post_comments' || name === 'reply_to_comment') {
		return handleInboxTool(name, args);
	}

	throw new Error(`Unknown tool: ${name}`);
}

function ok(data: unknown) {
	return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
}

async function handleAutomationTool(name: string, args: any) {
	const user = await getDefaultUser();
	if (!user) throw new Error('No active user found in database.');

	if (name === 'list_automations') {
		let q = supabase.from('automations').select('*').eq('user_id', user.id).order('created_at', { ascending: false });
		if (args?.triggerSource && args.triggerSource !== 'all') q = q.eq('trigger_source', args.triggerSource);
		if (args?.activeOnly === true) q = q.eq('is_active', true);
		const { data, error } = await q;
		if (error) throw new Error(error.message);
		let results = data || [];
		if (args?.search) {
			const needle = String(args.search).trim().toLowerCase();
			results = results.filter((row: any) => String(row.name || '').toLowerCase().includes(needle) || String(row.trigger_value || '').toLowerCase().includes(needle) || String(row.response_content?.link_url || '').toLowerCase().includes(needle));
		}
		return ok({ count: results.length, automations: results });
	}

	if (name === 'get_automation') {
		const { data, error } = await supabase.from('automations').select('*').eq('id', args.automationId).eq('user_id', user.id).single();
		if (error || !data) throw new Error(`Automation not found: ${error?.message || args.automationId}`);
		return ok({ automation: data });
	}

	if (name === 'create_automation') {
		const message = (args.responseMessage || '').trim();
		const linkUrl = args.linkUrl ? String(args.linkUrl).trim() : undefined;
		const rawLinkTitle = args.linkTitle !== undefined ? String(args.linkTitle).trim() : undefined;
		validateMetaLimits(message, linkUrl, rawLinkTitle);
		const linkTitle = (rawLinkTitle || 'Open Guide').slice(0, 20);
		const defaultPublicReplies = ['sent you a dm', 'just sent. check your inbox', 'check your inbox now', "check your dm's"];
		const publicReplies = Array.isArray(args.publicReplies) && args.publicReplies.length > 0 ? args.publicReplies : defaultPublicReplies;
		const content: any = { message, check_follow: args.checkFollow === true, reply_mode: args.replyMode || 'both', public_replies: publicReplies };
		if (linkUrl) { content.link_url = linkUrl; content.link_title = linkTitle; }
		const { data, error } = await supabase.from('automations').insert({ user_id: user.id, name: args.name, trigger_source: args.triggerSource, trigger_type: args.triggerType || 'keyword', trigger_value: args.triggerValue, response_type: 'pro', response_content: content, is_active: true }).select('*').single();
		if (error) throw new Error(`Failed to create automation: ${error.message}`);
		return ok({ success: true, automation: data });
	}

	if (name === 'update_automation') {
		const { data: existing, error: fetchError } = await supabase.from('automations').select('*').eq('id', args.automationId).eq('user_id', user.id).single();
		if (fetchError || !existing) throw new Error(`Automation not found: ${fetchError?.message || args.automationId}`);
		const mergedContent: any = { ...(existing.response_content || {}) };
		if (args.responseMessage !== undefined) mergedContent.message = String(args.responseMessage).trim();
		if (args.linkUrl !== undefined) {
			const trimmedUrl = args.linkUrl === null ? '' : String(args.linkUrl).trim();
			if (!trimmedUrl) { delete mergedContent.link_url; delete mergedContent.link_title; } else { mergedContent.link_url = trimmedUrl; if (!mergedContent.link_title && args.linkTitle === undefined) mergedContent.link_title = 'Open Guide'; }
		}
		if (args.linkTitle !== undefined) { const t = String(args.linkTitle).trim(); if (t) mergedContent.link_title = t; else delete mergedContent.link_title; }
		if (args.publicReplies !== undefined) { if (!Array.isArray(args.publicReplies)) throw new Error('publicReplies must be an array.'); mergedContent.public_replies = args.publicReplies; }
		if (args.checkFollow !== undefined) mergedContent.check_follow = Boolean(args.checkFollow);
		if (args.replyMode !== undefined) mergedContent.reply_mode = args.replyMode;
		validateMetaLimits(String(mergedContent.message || ''), mergedContent.link_url, mergedContent.link_title);
		const updatePayload: any = { response_content: mergedContent, updated_at: new Date().toISOString() };
		if (args.name !== undefined) updatePayload.name = String(args.name).trim();
		if (args.triggerSource !== undefined) updatePayload.trigger_source = args.triggerSource;
		if (args.triggerType !== undefined) updatePayload.trigger_type = args.triggerType;
		if (args.triggerValue !== undefined) updatePayload.trigger_value = String(args.triggerValue).toLowerCase();
		if (args.isActive !== undefined) updatePayload.is_active = Boolean(args.isActive);
		if (args.specificMediaId !== undefined) updatePayload.specific_media_id = args.specificMediaId === null ? null : String(args.specificMediaId).trim() || null;
		const { data, error } = await supabase.from('automations').update(updatePayload).eq('id', args.automationId).eq('user_id', user.id).select('*').single();
		if (error) throw new Error(`Failed to update automation: ${error.message}`);
		return ok({ success: true, automation: data });
	}

	if (name === 'toggle_automation') {
		const { data, error } = await supabase.from('automations').update({ is_active: Boolean(args.isActive), updated_at: new Date().toISOString() }).eq('id', args.automationId).eq('user_id', user.id).select('id, name, is_active').single();
		if (error) throw new Error(`Failed to toggle automation: ${error.message}`);
		return ok({ success: true, updated: data });
	}

	if (name === 'delete_automation') {
		const { error } = await supabase.from('automations').delete().eq('id', args.automationId).eq('user_id', user.id);
		if (error) throw new Error(`Failed to delete automation: ${error.message}`);
		return ok({ success: true, deleted_id: args.automationId });
	}

	if (name === 'get_assistant_settings') {
		return ok({ groq_auto_reply_enabled: user.groq_auto_reply_enabled ?? false, ai_context: user.ai_context ?? '', ai_model: user.ai_model ?? 'llama-3.3-70b-versatile', ai_base_url: user.ai_base_url ?? 'https://api.groq.com/openai/v1' });
	}

	if (name === 'update_assistant_settings') {
		const updatePayload: any = {};
		if (typeof args?.enabled === 'boolean') updatePayload.groq_auto_reply_enabled = args.enabled;
		if (typeof args?.contextPrompt === 'string') updatePayload.ai_context = args.contextPrompt;
		const { error } = await supabase.from('users').update(updatePayload).eq('id', user.id);
		if (error) throw new Error(`Failed to update assistant settings: ${error.message}`);
		return ok({ success: true, updated_settings: updatePayload });
	}

	if (name === 'list_ice_breakers') {
		const { data, error } = await supabase.from('ice_breakers').select('*').eq('user_id', user.id);
		if (error) throw new Error(error.message);
		return ok({ count: data?.length || 0, ice_breakers: data || [] });
	}

	if (name === 'create_ice_breaker') {
		const { data, error } = await supabase.from('ice_breakers').insert({ user_id: user.id, question: args.question.slice(0, 80), response: args.response }).select('*').single();
		if (error) throw new Error(`Failed to create ice breaker: ${error.message}`);
		return ok({ success: true, ice_breaker: data });
	}

	if (name === 'delete_ice_breaker') {
		const { error } = await supabase.from('ice_breakers').delete().eq('id', args.iceBreakerId).eq('user_id', user.id);
		if (error) throw new Error(`Failed to delete ice breaker: ${error.message}`);
		return ok({ success: true, deleted_id: args.iceBreakerId });
	}

	throw new Error(`Unknown automation tool: ${name}`);
}

async function handleContentTool(name: string, args: any, accountId: string) {
	if (name === 'list_content_pipeline') {
		let q = supabase.from('content_posts').select('*').eq('account_id', accountId).order('created_at', { ascending: false });
		if (args?.status && args.status !== 'ALL') q = q.eq('status', args.status);
		const { data, error } = await q;
		if (error) throw new Error(error.message);
		return ok({ count: data?.length || 0, posts: data || [] });
	}

	if (name === 'create_or_update_content_post') {
		const postId = args.id || `post_${Date.now()}`;
		const payload: any = { id: postId, account_id: accountId, title: args.title, status: args.status || 'DRAFT', updated_at: new Date().toISOString() };
		if (args.description !== undefined) payload.description = args.description;
		if (args.scheduledDate !== undefined) payload.scheduled_date = args.scheduledDate;
		if (args.thumbnail !== undefined) payload.thumbnail = args.thumbnail;
		if (args.transcript !== undefined) payload.transcript = args.transcript;
		const { data, error } = await supabase.from('content_posts').upsert(payload).select('*').single();
		if (error) throw new Error(`Failed to save content post: ${error.message}`);
		return ok({ success: true, post: data });
	}

	if (name === 'update_post_transcript') {
		const ids: string[] = Array.isArray(args.postIds) && args.postIds.length > 0 ? args.postIds : args.postId ? [args.postId] : [];
		if (ids.length === 0) throw new Error('Provide either postId or postIds');
		const { data, error } = await supabase.from('content_posts').update({ transcript: args.transcript, updated_at: new Date().toISOString() }).in('id', ids).eq('account_id', accountId).select('id, title, status, updated_at');
		if (error) throw new Error(`Failed to update transcript: ${error.message}`);
		return ok({ success: true, updated_count: data?.length || 0, updated_posts: data || [] });
	}

	if (name === 'delete_content_post') {
		const { error } = await supabase.from('content_posts').delete().eq('id', args.postId).eq('account_id', accountId);
		if (error) throw new Error(`Failed to delete post: ${error.message}`);
		return ok({ success: true, deleted_id: args.postId });
	}

	if (name === 'get_topic_bullseye') {
		const { data, error } = await supabase.from('account_strategy').select('bullseye_data').eq('account_id', accountId).maybeSingle();
		if (error) throw new Error(error.message);
		return ok(data?.bullseye_data || { rings: [] });
	}

	if (name === 'update_topic_bullseye') {
		const { data, error } = await supabase.from('account_strategy').upsert({ account_id: accountId, bullseye_data: { rings: args.rings }, updated_at: new Date().toISOString() }).select('*').single();
		if (error) throw new Error(`Failed to update bullseye: ${error.message}`);
		return ok({ success: true, bullseye: data?.bullseye_data });
	}

	if (name === 'get_post_analysis') {
		const { data, error } = await supabase.from('account_strategy').select('post_analysis_data').eq('account_id', accountId).maybeSingle();
		if (error) throw new Error(error.message);
		return ok(data?.post_analysis_data || {});
	}

	if (name === 'update_post_analysis') {
		const { data, error } = await supabase.from('account_strategy').upsert({ account_id: accountId, post_analysis_data: { summary: args.summary }, updated_at: new Date().toISOString() }).select('*').single();
		if (error) throw new Error(`Failed to update post analysis: ${error.message}`);
		return ok({ success: true, post_analysis: data?.post_analysis_data });
	}

	throw new Error(`Unknown content tool: ${name}`);
}

async function handleInboxTool(name: string, args: any) {
	const user = await getDefaultUser();
	if (!user) throw new Error('No active user or access token found in database.');

	if (name === 'list_conversations') {
		const limit = Math.min(Number(args?.limit) || 20, 100);
		let q = supabase.from('conversations').select('*').eq('user_id', user.id).order('last_message_at', { ascending: false }).limit(limit);
		if (args?.platform && args.platform !== 'all') q = q.eq('platform', args.platform);
		const { data, error } = await q;
		if (error) throw new Error(error.message);
		return ok({ count: data?.length || 0, conversations: data || [] });
	}

	if (name === 'get_conversation_messages') {
		const { data, error } = await supabase.from('messages').select('*').eq('conversation_id', args.conversationId).order('created_at', { ascending: true }).limit(Math.min(Number(args?.limit) || 50, 100));
		if (error) throw new Error(error.message);
		return ok({ count: data?.length || 0, messages: data || [] });
	}

	if (name === 'send_direct_message') {
		const messageText = (args?.message || '').trim();
		if (!messageText) throw new Error('Guardrail: Message body cannot be empty.');
		const linkUrl = args?.linkUrl ? String(args.linkUrl).trim() : undefined;
		const linkTitle = (args?.linkTitle ? String(args.linkTitle).trim() : 'Open Guide').slice(0, 20);
		if (linkUrl) {
			if (!linkUrl.startsWith('http://') && !linkUrl.startsWith('https://')) throw new Error('Guardrail: linkUrl must start with http:// or https://');
			if (messageText.length > 640) throw new Error(`Guardrail: Message exceeds 640 char limit for Button Templates.`);
		} else if (messageText.length > 1000) throw new Error(`Guardrail: Message exceeds 1000 char limit.`);
		const { data: conv, error: convErr } = await supabase.from('conversations').select('*').eq('id', args.conversationId).single();
		if (convErr || !conv) throw new Error(`Conversation not found for ID: ${args.conversationId}`);
		const messagePayload = linkUrl ? { attachment: { type: 'template', payload: { template_type: 'button', text: messageText.slice(0, 640), buttons: [{ type: 'web_url', url: linkUrl, title: linkTitle }] } } } : { text: messageText };
		const sendRes = await fetch(`https://graph.facebook.com/v21.0/me/messages?access_token=${encodeURIComponent(user.access_token)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ recipient: { id: conv.recipient_id }, message: messagePayload }) });
		const sendJson: any = await sendRes.json();
		if (!sendRes.ok || sendJson.error) throw new Error(`Meta API Delivery Failed: ${JSON.stringify(sendJson.error || sendJson)}`);
		const msgId = sendJson.message_id || `mid_${Date.now()}`;
		await supabase.from('messages').insert({ id: msgId, conversation_id: conv.id, user_id: user.id, sender_id: user.page_id || String(user.id), sender_username: user.username, content: messageText, platform: conv.platform, sender_type: 'user', is_from_instagram: conv.platform !== 'facebook', created_at: new Date().toISOString() });
		await supabase.from('conversations').update({ last_message_at: new Date().toISOString(), last_message_snippet: messageText.slice(0, 150) }).eq('id', conv.id);
		return ok({ success: true, message_id: msgId, recipient: conv.recipient_username, platform: conv.platform });
	}

	if (name === 'search_inbox') {
		const queryStr = (args?.query || '').trim();
		if (queryStr.length < 2) throw new Error('Guardrail: Search query must be at least 2 characters.');
		let q = supabase.from('messages').select('id, conversation_id, sender_username, sender_type, content, platform, created_at').ilike('content', `%${queryStr}%`).order('created_at', { ascending: false }).limit(Math.min(Number(args?.limit) || 30, 100));
		if (args?.platform && args.platform !== 'all') q = q.eq('platform', args.platform);
		const { data, error } = await q;
		if (error) throw new Error(error.message);
		return ok({ query: queryStr, matches_count: data?.length || 0, messages: data || [] });
	}

	if (name === 'list_post_comments') {
		let q = supabase.from('post_comments').select('*').order('created_at', { ascending: false }).limit(Math.min(Number(args?.limit) || 30, 100));
		if (args?.platform && args.platform !== 'all') q = q.eq('platform', args.platform);
		if (args?.postId) q = q.eq('post_id', args.postId);
		const { data, error } = await q;
		if (error) throw new Error(error.message);
		return ok({ count: data?.length || 0, comments: data || [] });
	}

	if (name === 'reply_to_comment') {
		const replyText = (args?.message || '').trim();
		if (!replyText) throw new Error('Guardrail: Reply cannot be empty.');
		if (replyText.length > 300) throw new Error('Guardrail: Comment reply exceeds 300 character limit.');
		const { data: parentComment } = await supabase.from('post_comments').select('*').eq('id', args.commentId).maybeSingle();
		const isFb = parentComment?.platform === 'facebook';
		const endpoint = isFb ? `${args.commentId}/comments` : `${args.commentId}/replies`;
		const res = await fetch(`https://graph.facebook.com/v21.0/${endpoint}?access_token=${encodeURIComponent(user.access_token)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: replyText }) });
		const json: any = await res.json();
		if (!res.ok || json.error) throw new Error(`Meta API Comment Reply Failed: ${JSON.stringify(json.error || json)}`);
		return ok({ success: true, reply_id: json.id, comment_id: args.commentId });
	}

	throw new Error(`Unknown inbox tool: ${name}`);
}
