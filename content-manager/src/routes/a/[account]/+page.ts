import { error } from '@sveltejs/kit';
import type { PageLoad } from './$types';
import { supabase } from '$lib/supabase';

export const load: PageLoad = async ({ params }) => {
	const account = params.account;

	try {
		const [snapshotRes, historyRes, strategyRes, postsDbRes, automationsRes] = await Promise.all([
			supabase
				.from('account_latest_snapshots')
				.select('*')
				.eq('account_id', account)
				.maybeSingle(),
			supabase
				.from('account_daily_analytics')
				.select('date, reach, engaged, views, clicks, followers, instagram, facebook, combined')
				.eq('account_id', account)
				.order('date', { ascending: true }),
			supabase
				.from('account_strategy')
				.select('bullseye_data, post_analysis_data')
				.eq('account_id', account)
				.maybeSingle(),
			supabase
				.from('content_posts')
				.select('*')
				.eq('account_id', account)
				.order('created_at', { ascending: false }),
			supabase
				.from('automations')
				.select('id, name, trigger_source, trigger_value, response_content, specific_media_id, is_active')
		]);

		const snapshot = snapshotRes.data || {};
		const rawData = {
			profile_info: snapshot.profile_info || null,
			facebook_profile_info: snapshot.facebook_profile_info || null,
			account_insights: snapshot.account_insights || [],
			facebook_account_insights: snapshot.facebook_account_insights || [],
			media_posts: snapshot.media_posts || [],
			facebook_posts: snapshot.facebook_posts || [],
			media_insights: snapshot.media_insights || {},
			historical_stats: historyRes.data || [],
			last_updated: snapshot.updated_at || null
		};

		const bullseyeData = strategyRes.data?.bullseye_data || { rings: [] };
		const postAnalysisData = strategyRes.data?.post_analysis_data || {};
		const postTranscripts: Record<string, string> = {};
		const postsData = (postsDbRes.data || []).map((p) => {
			if (p.transcript) {
				postTranscripts[p.id] = p.transcript;
			}
			return {
				id: p.id,
				title: p.title,
				status: p.status,
				scheduledDate: p.scheduled_date,
				description: p.description,
				likes: p.likes ?? 0,
				comments: p.comments ?? 0,
				shares: p.shares ?? 0,
				thumbnail: p.thumbnail ?? '',
				transcript: p.transcript ?? null
			};
		});

		const postAutomations: Record<string, Array<{
			id: string;
			name: string;
			triggerSource: string;
			triggerWords: string;
			message: string | null;
			linkUrl: string | null;
			linkTitle: string | null;
			isActive: boolean;
		}>> = {};

		for (const auto of automationsRes.data || []) {
			const rawIds = auto.specific_media_id || '';
			for (const mediaId of rawIds.split(',').map((s: string) => s.trim()).filter(Boolean)) {
				if (!postAutomations[mediaId]) postAutomations[mediaId] = [];
				postAutomations[mediaId].push({
					id: auto.id,
					name: auto.name,
					triggerSource: auto.trigger_source,
					triggerWords: auto.trigger_value,
					message: auto.response_content?.message || null,
					linkUrl: auto.response_content?.link_url || null,
					linkTitle: auto.response_content?.link_title || null,
					isActive: Boolean(auto.is_active)
				});
			}
		}

		return {
			account,
			postsData,
			rawData,
			syncError: snapshot.sync_error || null,
			bullseyeData,
			postAnalysisData,
			postTranscripts,
			postAutomations
		};
	} catch (e) {
		throw error(404, 'Account data not found');
	}
};
