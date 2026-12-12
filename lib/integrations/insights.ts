import { prisma } from "@/lib/db/client";
import { getWorkspaceInstagramAccount } from "@/lib/instagram-accounts";
import {
  createInstagramContext,
  getAllUserMedia,
  getMediaInsights,
  PermissionError,
  type InstagramMedia,
} from "@/lib/instagram/provider";
import { ensureFollowerHistory, getFollowerHistory } from "@/lib/reports/follower-history";
import type { ServiceContext } from "./auth";
import { ApiError } from "./http";

const CONCURRENCY = 8;
const isVideoLike = (m: InstagramMedia) => m.media_product_type === "REELS" || m.media_type === "VIDEO";

/** Read-only post performance for one Instagram account in the key's workspace. */
export async function getPostInsights(context: ServiceContext, input: { count: number; instagramAccountId?: string }) {
  const account = await getWorkspaceInstagramAccount(context.workspaceId, input.instagramAccountId ?? null);
  if (!account) throw new ApiError("Instagram account not connected", 404);
  const accessToken = await createInstagramContext(account);
  const media = await getAllUserMedia({ context: accessToken, max: input.count });

  let insightsAvailable = false;
  let permissionDenied = false;
  const insights: Array<Awaited<ReturnType<typeof getMediaInsights>> | null> = new Array(media.length).fill(null);
  let cursor = 0;
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, media.length) }, async () => {
    while (cursor < media.length) {
      const i = cursor++;
      const m = media[i];
      const metrics = isVideoLike(m) ? ["views", "reach", "saved", "shares"] : ["reach", "saved", "shares"];
      try {
        insights[i] = await getMediaInsights({ context: accessToken, mediaId: m.id, metrics });
        insightsAvailable = true;
      } catch (err) {
        if (err instanceof PermissionError) permissionDenied = true;
      }
    }
  }));

  const posts = media.map((m, i) => ({
    date: m.timestamp,
    type: m.media_product_type ?? m.media_type,
    caption: m.caption?.trim().slice(0, 120) ?? null,
    url: m.permalink ?? null,
    views: insights[i]?.views ?? null,
    reach: insights[i]?.reach ?? null,
    likes: m.like_count ?? 0,
    comments: m.comments_count ?? 0,
    saved: insights[i]?.saved ?? null,
    shares: insights[i]?.shares ?? null,
  }));

  let followers: number | null = null;
  let followerHistory: Array<{ date: string; followers: number }> = [];
  try {
    followers = await ensureFollowerHistory({ id: account.id, instagramId: account.instagramId }, accessToken);
    followerHistory = (await getFollowerHistory(account.id)).slice(-14);
  } catch {
    // Follower data is optional; post metrics are still returned.
  }

  const accounts = await prisma.instagramAccount.findMany({
    where: { workspaceId: context.workspaceId },
    orderBy: { connectedAt: "desc" },
    select: { id: true, username: true },
  });

  return {
    account: account.username,
    accounts,
    insightsAvailable: insightsAvailable && !permissionDenied,
    followers,
    followerHistory,
    posts,
  };
}
