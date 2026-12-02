import { type ChannelContent, SourceError } from "@plugscape/sdk";
import { catalog } from "./catalog.ts";
import { CARD_ASPECT } from "./consts.ts";
import { logInfo, logWarn } from "./logger.ts";

const CHANNEL_SORTS: Readonly<Record<string, string>> = {
  latest: "time",
  popular: "hits",
};

/** App 首页订阅渠道：复用目录第一页，分别按最近更新和最高人气排序。 */
export async function getChannel(channelId: string): Promise<ChannelContent> {
  const sort = CHANNEL_SORTS[channelId];
  if (!sort) {
    logWarn("未知渠道", { channelId });
    throw new SourceError("NOT_FOUND", `未知渠道：${channelId}`);
  }
  const page = await catalog({ by: [sort] }, undefined);
  logInfo("渠道加载完成", { channelId, items: page.items.length });
  return {
    items: page.items,
    layout: "wide",
    aspect: CARD_ASPECT,
  };
}
