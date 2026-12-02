import {
  type ChannelContent,
  type MediaRow,
  SourceError,
} from "@plugscape/sdk";
import { CARD_ASPECT } from "./consts.ts";
import { home } from "./home.ts";
import { logInfo, logWarn } from "./logger.ts";

const HOME_CHANNEL_PATTERN = /^home-([1-4])$/;
/** 四个渠道通常会被连续加载，短暂缓存首页结果，避免重复请求和重复评分查询。 */
const HOME_CACHE_TTL_MS = 30_000;

let homeCache: { rows: MediaRow[]; at: number } | null = null;
let homePending: Promise<MediaRow[]> | null = null;

async function loadHomeRows(): Promise<MediaRow[]> {
  if (homeCache && Date.now() - homeCache.at < HOME_CACHE_TTL_MS) {
    return homeCache.rows;
  }
  if (!homePending) {
    homePending = home()
      .then(({ rows }) => {
        homeCache = { rows, at: Date.now() };
        return rows;
      })
      .finally(() => {
        homePending = null;
      });
  }
  return homePending;
}

/** App 首页订阅渠道：复用插件首页的前四个视频栏目。 */
export async function getChannel(channelId: string): Promise<ChannelContent> {
  const match = HOME_CHANNEL_PATTERN.exec(channelId);
  if (!match) {
    logWarn("未知渠道", { channelId });
    throw new SourceError("NOT_FOUND", `未知渠道：${channelId}`);
  }

  const index = Number(match[1]) - 1;
  const rows = await loadHomeRows();
  const row = rows[index];
  if (!row) {
    logWarn("首页栏目不存在", { channelId, rows: rows.length });
    return { items: [], layout: "wide", aspect: CARD_ASPECT };
  }

  logInfo("渠道加载完成", {
    channelId,
    title: row.title,
    items: row.items.length,
  });
  return {
    items: row.items,
    layout: row.layout ?? "wide",
    aspect: row.aspect ?? CARD_ASPECT,
  };
}
