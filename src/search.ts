import type { SearchOptions, SearchResult } from "@plugscape/sdk";
import { queryRatings } from "./bgm.ts";
import { SITE_URL } from "./consts.ts";
import type { HtmlDocument } from "./html.ts";
import { logInfo } from "./logger.ts";
import { applyRatings, parseCards } from "./media.ts";
import { loadPage } from "./verify.ts";

function searchScope(document: HtmlDocument) {
  return (
    document.selectFirst(
      "#site-content #list_videos_common_videos_list #mdym",
    ) ??
    document.selectFirst("#site-content #list_videos_common_videos_list") ??
    document.selectFirst("#site-content")
  );
}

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

  const { document } = await loadPage(
    `${SITE_URL}/vod/search.html?wd=${encodeURIComponent(keyword)}`,
    `${SITE_URL}/`,
  );
  const scope = searchScope(document);
  const items = scope ? parseCards(scope) : [];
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
