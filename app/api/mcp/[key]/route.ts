import { apiError, ApiError } from "@/lib/integrations/http";
import { GET as mcpGet, POST as mcpPost } from "../route";

// Same read-only MCP endpoint, with the service key in the path for MCP clients
// that cannot send request headers. Treat this URL like a password.
export const maxDuration = 60;

type Params = { params: Promise<{ key: string }> };

async function withKey(request: Request, { params }: Params) {
  const { key } = await params;
  if (!/^orp_[A-Za-z0-9_-]{43}$/.test(key)) throw new ApiError("Invalid service key", 401);
  const headers = new Headers(request.headers);
  headers.set("authorization", `Bearer ${key}`);
  const init: RequestInit & { duplex?: "half" } = { method: request.method, headers };
  if (request.method === "POST") { init.body = request.body; init.duplex = "half"; }
  return new Request(new URL("/api/mcp", request.url), init);
}

export async function GET(request: Request, context: Params) {
  try { return await mcpGet(await withKey(request, context)); }
  catch (error) { return apiError(error); }
}

export async function POST(request: Request, context: Params) {
  try { return await mcpPost(await withKey(request, context)); }
  catch (error) { return apiError(error); }
}
