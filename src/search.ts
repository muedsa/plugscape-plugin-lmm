import type { SearchOptions, SearchResult } from "@plugscape/sdk";
import { queryRatings } from "./bgm.ts";
import { SITE_URL } from "./consts.ts";
import { logInfo } from "./logger.ts";
import { applyRatings, asRows, type CardRow, cardsFromRows } from "./media.ts";
import { SEARCH_QUERY } from "./queries.ts";
import { loadPage } from "./verify.ts";

/**
 * 站点搜索。lmm-plugin 只使用搜索页第一页，这里保持同样的行为：
 * 第二页起返回空列表，避免重复展示第一页结果。
 */
export async function search(
  query: string,
  options?: SearchOptions,
): Promise<SearchResult> {
  const started = Date.now();
  const keyword = query.trim();
  if (!keyword) return { items: [], hasMore: false, title: "搜索结果" };

  const page = options?.page ?? 1;
  if (page > 1) {
    logInfo("搜索只支持第一页，忽略后续页", { page });
    return { items: [], hasMore: false, title: "搜索结果" };
  }

  const { data } = await loadPage(
    `${SITE_URL}/vod/search.html?wd=${encodeURIComponent(keyword)}`,
    `${SITE_URL}/`,
    SEARCH_QUERY,
  );
  const cardRows = data.cards.length > 0 ? data.cards : data.fallbackCards;
  const items = cardsFromRows(asRows<CardRow>(cardRows));
  const ratings = await queryRatings(items);
  const result: SearchResult = {
    items: applyRatings(items, ratings),
    hasMore: false,
    title: "搜索结果",
    layout: "wide",
  };
  logInfo("搜索完成", {
    keywordLength: keyword.length,
    items: result.items.length,
    ms: Date.now() - started,
  });
  return result;
}
