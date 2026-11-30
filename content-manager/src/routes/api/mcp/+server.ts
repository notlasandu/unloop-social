import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { allTools, handleTool } from '$lib/server/mcp/tools.js';
import type { RequestHandler } from './$types';
import { timingSafeEqual } from 'node:crypto';
import { z } from 'zod';

function safeEqual(a: string, b: string): boolean {
	const bufA = Buffer.from(a);
	const bufB = Buffer.from(b);
	if (bufA.length !== bufB.length) return false;
	return timingSafeEqual(bufA, bufB);
}

function checkAuth(request: Request, url: URL): boolean {
	const secret = process.env.MCP_SECRET || process.env.CRON_SECRET;
	if (!secret) return false;

	const header = request.headers.get('authorization') || '';
	const bearer = header.startsWith('Bearer ') ? header.slice(7).trim() : null;
	const apiKey = request.headers.get('x-api-key')?.trim() || null;
	const queryKey = (url.searchParams.get('key') || url.searchParams.get('secret'))?.trim() || null;

	const candidate = bearer || apiKey || queryKey;
	if (!candidate) return false;
	return safeEqual(candidate, secret);
}

function corsHeaders() {
	return {
		'Access-Control-Allow-Origin': '*',
		'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
		'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-api-key, MCP-Protocol-Version, Mcp-Session-Id',
		'Cache-Control': 'no-store',
		'X-Content-Type-Options': 'nosniff'
	};
}

function toZodType(def: any): z.ZodTypeAny {
	let zType: z.ZodTypeAny;
	if (Array.isArray(def.enum) && def.enum.length > 0) {
		zType = z.enum(def.enum as [string, ...string[]]);
	} else if (def.type === 'boolean') {
		zType = z.boolean();
	} else if (def.type === 'number') {
		zType = z.number();
	} else if (def.type === 'array') {
		zType = z.array(z.any());
	} else if (def.type === 'object') {
		zType = z.record(z.string(), z.any());
	} else {
		zType = z.string();
	}
	return def.description ? zType.describe(def.description) : zType;
}

function buildServer(): McpServer {
	const server = new McpServer({ name: 'copium-builder', version: '2.0.0' });

	for (const tool of allTools) {
		const shape: Record<string, z.ZodTypeAny> = {};
		const required: string[] = (tool.inputSchema as any).required || [];
		for (const [key, def] of Object.entries((tool.inputSchema as any).properties || {})) {
			const zType = toZodType(def);
			shape[key] = required.includes(key) ? zType : zType.optional();
		}

		server.tool(tool.name, tool.description, shape, async (args) => {
			return handleTool(tool.name, args);
		});
	}

	return server;
}

export const OPTIONS: RequestHandler = async () => {
	return new Response(null, { status: 204, headers: corsHeaders() });
};

export const GET: RequestHandler = async () => {
	return new Response(
		JSON.stringify({
			jsonrpc: '2.0',
			error: { code: -32000, message: 'Method not allowed: stateless MCP server uses POST only.' },
			id: null
		}),
		{
			status: 405,
			headers: {
				'Content-Type': 'application/json',
				Allow: 'POST, OPTIONS',
				...corsHeaders()
			}
		}
	);
};

export const DELETE: RequestHandler = async () => {
	return new Response(
		JSON.stringify({
			jsonrpc: '2.0',
			error: { code: -32000, message: 'Method not allowed: stateless MCP server has no sessions.' },
			id: null
		}),
		{
			status: 405,
			headers: {
				'Content-Type': 'application/json',
				Allow: 'POST, OPTIONS',
				...corsHeaders()
			}
		}
	);
};

export const POST: RequestHandler = async ({ request, url }) => {
	if (!checkAuth(request, url)) {
		return new Response(
			JSON.stringify({
				jsonrpc: '2.0',
				error: { code: -32001, message: 'Unauthorized: missing or invalid MCP token.' },
				id: null
			}),
			{
				status: 401,
				headers: { 'Content-Type': 'application/json', ...corsHeaders() }
			}
		);
	}

	const server = buildServer();
	const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true });
	await server.connect(transport);
	try {
		const response = await transport.handleRequest(request);
		const newHeaders = new Headers(response.headers);
		for (const [k, v] of Object.entries(corsHeaders())) newHeaders.set(k, v);
		return new Response(response.body, { status: response.status, headers: newHeaders });
	} finally {
		await server.close().catch(() => {});
	}
};
