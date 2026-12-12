import { z } from "zod";
import { getCampaign, getCampaignStats, listCampaigns } from "./campaigns";
import { getPostInsights } from "./insights";
import { requireScope, type ServiceContext } from "./auth";
import { ApiError } from "./http";

const idSchema = { type: "object", properties: { id: { type: "string", minLength: 1, maxLength: 100 } }, required: ["id"], additionalProperties: false };
const tools = [
  { name: "list_campaigns", description: "List up to 100 campaigns in this workspace; use get_campaign for complete settings and destination links.", inputSchema: { type: "object", properties: {}, additionalProperties: false } },
  { name: "get_campaign", description: "Read campaign settings and ordered destination links. Missing links are null, not invented.", inputSchema: idSchema },
  { name: "get_campaign_stats", description: "Read aggregate send outcomes and raw link requests, not recipient conversions.", inputSchema: idSchema },
  { name: "get_post_insights", description: "Read recent Instagram post performance from Meta: views, reach, likes, comments, saves, shares per post, plus current followers and the last 14 days of follower totals. Null metrics are unavailable, not zero.",
    inputSchema: { type: "object", properties: { count: { type: "integer", minimum: 1, maximum: 50, description: "Number of most recent posts (default 20)" }, instagramAccountId: { type: "string", maxLength: 100, description: "Optional account id from the accounts list; defaults to the most recently connected account" } }, additionalProperties: false } },
];

export function listTools(context: ServiceContext) {
  if (!context.scopes.includes("campaigns:read")) return [];
  return tools.map(tool => ({ ...tool, annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } }));
}

export async function callTool(context: ServiceContext, name: string, args: unknown) {
  requireScope(context, "campaigns:read");
  if (name === "list_campaigns") {
    if (!z.object({}).strict().safeParse(args).success) throw new ApiError("Invalid tool arguments");
    return listCampaigns(context);
  }
  if (name === "get_post_insights") {
    const input = z.object({ count: z.number().int().min(1).max(50).default(20), instagramAccountId: z.string().min(1).max(100).optional() }).strict().safeParse(args);
    if (!input.success) throw new ApiError("Invalid tool arguments");
    return getPostInsights(context, input.data);
  }
  if (!tools.some(tool => tool.name === name)) throw new ApiError("Unknown tool", 404);
  const input = z.object({ id: z.string().min(1).max(100) }).strict().safeParse(args);
  if (!input.success) throw new ApiError("Campaign id required");
  return name === "get_campaign" ? getCampaign(context, input.data.id) : getCampaignStats(context, input.data.id);
}
