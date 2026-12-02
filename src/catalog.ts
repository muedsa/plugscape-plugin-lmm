import type { CatalogConfig, CatalogPage, MediaSummary } from "@plugscape/sdk";
import { queryRatings } from "./bgm.ts";
import { SITE_URL } from "./consts.ts";
import type { HtmlDocument, HtmlElement } from "./html.ts";
import { logInfo, logWarn } from "./logger.ts";
import { applyRatings, parseCards } from "./media.ts";
import { firstNumber } from "./util.ts";
import { loadPage } from "./verify.ts";

const SORTS = [
  { label: "最近更新", value: "time", selected: true },
  { label: "最高人气", value: "hits" },
  { label: "最高评分", value: "score" },
  { label: "最多点赞", value: "up" },
] as const;

const FILTER_NAMES = ["动态漫", "AI漫剧"] as const;
const DEFAULT_SORT = "time";
/** 过滤空页时最多连续请求的页数，防止模板分页异常造成死循环。 */
const MAX_PAGE_STEPS = 10;

export function catalogConfig(): CatalogConfig {
  return {
    groups: [
      {
        key: "by",
        title: "排序",
        required: true,
        options: SORTS.map((sort) => ({
          label: sort.label,
          value: sort.value,
          selected: "selected" in sort,
        })),
      },
      {
        key: "filterByName",
        title: "过滤",
        multiple: true,
        options: FILTER_NAMES.map((name) => ({
          label: name,
          value: name,
          selected: true,
        })),
      },
    ],
  };
}

function normalizeSort(value: string | undefined): string {
  return SORTS.some((sort) => sort.value === value)
    ? (value as string)
    : DEFAULT_SORT;
}

function parseCursor(cursor: string | undefined): number {
  const page = Number(cursor ?? "1");
  return Number.isInteger(page) && page > 0 ? page : 1;
}

function pageScope(document: HtmlDocument): HtmlElement | null {
  return (
    document.selectFirst(
      "#site-content #list_videos_common_videos_list #mdym",
    ) ??
    document.selectFirst("#site-content #list_videos_common_videos_list") ??
    document.selectFirst("#site-content")
  );
}

/**
 * 从分页栏读取下一页页码。
 * 优先使用当前激活项后面的兄弟节点；模板结构变化时退回到所有大于当前页的链接。
 */
export function parseNextPage(
  document: HtmlDocument,
  currentPage: number,
): number | null {
  const items = document.select("ul.pagination li.page-item");
  const activeIndex = items.findIndex(
    (item) =>
      item.hasClass("active") ||
      item.selectFirst("span.page-link.active") !== null,
  );
  if (activeIndex >= 0) {
    const nextItem = items[activeIndex].nextElementSibling;
    const anchor = nextItem?.selectFirst("a.page-link") ?? null;
    if (anchor) {
      const textPage = firstNumber(anchor.text);
      if (textPage !== null && textPage > currentPage) return textPage;
      const hrefMatch = /\/page\/(\d+)(?:\.html)?/i.exec(
        anchor.attr("href") ?? "",
      );
      if (hrefMatch) {
        const hrefPage = Number(hrefMatch[1]);
        if (Number.isInteger(hrefPage) && hrefPage > currentPage)
          return hrefPage;
      }
    }
    return null;
  }

  let best: number | null = null;
  for (const anchor of document.select("ul.pagination a.page-link")) {
    const page = firstNumber(anchor.text);
    if (page !== null && page > currentPage && (best === null || page < best)) {
      best = page;
    }
  }
  return best;
}

export async function catalog(
  selection: Record<string, string[]>,
  cursor?: string,
): Promise<CatalogPage> {
  const started = Date.now();
  const sort = normalizeSort(selection?.by?.[0]);
  const filters = (selection?.filterByName ?? []).filter((name) =>
    (FILTER_NAMES as readonly string[]).includes(name),
  );
  const startPage = parseCursor(cursor);
  let page = startPage;

  for (let step = 0; step < MAX_PAGE_STEPS; step += 1) {
    const { document } = await loadPage(
      `${SITE_URL}/vod/search/by/${sort}/page/${page}.html`,
      `${SITE_URL}/`,
    );
    const scope = pageScope(document);
    let items: MediaSummary[] = scope ? parseCards(scope) : [];
    const next = parseNextPage(document, page);

    if (filters.length > 0 && items.length > 0) {
      items = items.filter(
        (item) => !filters.some((name) => item.title.includes(name)),
      );
      // 整页都被过滤掉时继续加载下一页，与 lmm-plugin 的递归行为一致。
      if (items.length === 0 && next !== null) {
        logInfo("目录整页被过滤，继续下一页", { page, next });
        page = next;
        continue;
      }
    }

    const ratings = await queryRatings(items);
    const result: CatalogPage = {
      items: applyRatings(items, ratings),
      next: next === null ? null : String(next),
    };
    logInfo("目录加载完成", {
      sort,
      filters: filters.length > 0 ? filters.join(",") : "none",
      startPage,
      page,
      items: result.items.length,
      next: result.next,
      ms: Date.now() - started,
    });
    return result;
  }

  logWarn("目录连续过滤页数过多，停止加载", {
    startPage,
    steps: MAX_PAGE_STEPS,
  });
  return { items: [], next: null };
}
