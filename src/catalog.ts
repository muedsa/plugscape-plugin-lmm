import type { CatalogConfig, CatalogPage, MediaSummary } from "@plugscape/sdk";
import { queryRatings } from "./bgm.ts";
import { SITE_URL } from "./consts.ts";
import { logInfo, logWarn } from "./logger.ts";
import { applyRatings, asRows, type CardRow, cardsFromRows } from "./media.ts";
import { CATALOG_QUERY } from "./queries.ts";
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

interface PageLinkRow {
  text?: string | null;
  href?: string | null;
}

export interface PaginationRows {
  next?: unknown;
  links?: unknown;
}

function pageFromRow(row: PageLinkRow, currentPage: number): number | null {
  const text = firstNumber(row.text ?? "");
  if (text !== null && text > currentPage) return text;

  const hrefMatch = /\/page\/(\d+)(?:\.html)?/i.exec(row.href ?? "");
  if (!hrefMatch) return null;
  const hrefPage = Number(hrefMatch[1]);
  return Number.isInteger(hrefPage) && hrefPage > currentPage ? hrefPage : null;
}

/**
 * 从原生的 next/links 查询结果读取下一页页码。
 * 优先使用当前激活项后面的链接，模板结构变化时退回到所有大于当前页的链接。
 */
export function parseNextPage(
  data: PaginationRows,
  currentPage: number,
): number | null {
  for (const row of asRows<PageLinkRow>(data.next)) {
    const page = pageFromRow(row, currentPage);
    if (page !== null) return page;
  }

  let best: number | null = null;
  for (const row of asRows<PageLinkRow>(data.links)) {
    const page = pageFromRow(row, currentPage);
    if (page !== null && (best === null || page < best)) {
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
    const { data } = await loadPage(
      `${SITE_URL}/vod/search/by/${sort}/page/${page}.html`,
      `${SITE_URL}/`,
      CATALOG_QUERY,
    );
    const cardRows = data.cards.length > 0 ? data.cards : data.fallbackCards;
    let items: MediaSummary[] = cardsFromRows(asRows<CardRow>(cardRows));
    const next = parseNextPage(data, page);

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
