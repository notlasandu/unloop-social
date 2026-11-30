import { createClient } from '@supabase/supabase-js';

const url = 'https://exkefrxudvgxymaulopu.supabase.co';
const key =
	process.env.SUPABASE_SERVICE_ROLE_KEY ||
	'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImV4a2Vmcnh1ZHZneHltYXVsb3B1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODc0MDM4MzIsImV4cCI6MjEwMjk3OTgzMn0.YIgapOjJ59LTZ8bJjp4hDTPph5yOas3jtRzLgGUKbGQ';

export const supabase = createClient(url, key, {
	auth: { persistSession: false, autoRefreshToken: false }
});

export async function getDefaultUser() {
	const { data } = await supabase.from('users').select('*').limit(1).maybeSingle();
	return data;
}
