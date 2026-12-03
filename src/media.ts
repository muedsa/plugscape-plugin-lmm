import type { MediaRow, MediaSummary } from "@plugscape/sdk";
import { withRatingBadge } from "./bgm.ts";
import { CARD_ASPECT, IMAGE_HEADERS, SITE_URL } from "./consts.ts";
import { absolutizeUrl, toPath } from "./util.ts";

const WHITESPACE = /[\s\u00a0]+/g;

/** 查询结果里的卡片字段。 */
export interface CardRow {
  href?: string | null;
  title?: string | null;
  cover?: string | null;
  subtitle?: string | null;
}

/** 查询结果里的栏目字段。 */
export interface SectionRow {
  title?: string | null;
  cards?: unknown;
}

/** 查询结果里的纯文本字段。 */
export interface TextRow {
  text?: string | null;
}

/** 宿主 DOM 文本已经归一化，这里再做一次兜底，兼容测试与不同宿主实现。 */
export function cleanText(value: unknown): string {
  return typeof value === "string" ? value.replace(WHITESPACE, " ").trim() : "";
}

/** 把查询返回的 null 或非数组值统一成数组。 */
export function asRows<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

/** 把卡片查询结果映射成宿主卡片，保留路径形式的稳定 ID。 */
export function cardsFromRows(rows: readonly CardRow[]): MediaSummary[] {
  const cards: MediaSummary[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const href = cleanText(row.href);
    const title = cleanText(row.title);
    if (!href || !title) continue;

    const id = toPath(href);
    if (!id || seen.has(id)) continue;
    seen.add(id);

    const coverUrl = cleanText(row.cover);
    const subtitle = cleanText(row.subtitle);
    cards.push({
      id,
      title,
      ...(subtitle ? { subtitle } : {}),
      ...(coverUrl
        ? {
            cover: {
              url: absolutizeUrl(coverUrl, SITE_URL),
              aspect: CARD_ASPECT,
              headers: IMAGE_HEADERS,
            },
          }
        : {}),
    });
  }
  return cards;
}

/** 把栏目查询结果映射成一行；没有标题或卡片时返回 null。 */
export function sectionFromRow(row: SectionRow, id: string): MediaRow | null {
  const title = cleanText(row.title);
  const items = cardsFromRows(asRows<CardRow>(row.cards));
  if (!title || items.length === 0) return null;
  return {
    id,
    title,
    layout: "wide",
    aspect: CARD_ASPECT,
    items,
  };
}

/** 给一批卡片补充 Bangumi 评分。 */
export function applyRatings(
  items: MediaSummary[],
  ratings: ReadonlyMap<string, number>,
): MediaSummary[] {
  if (ratings.size === 0) return items;
  return items.map((item) => {
    const score = ratings.get(item.id);
    if (score === undefined) return item;
    return { ...item, badge: withRatingBadge(item.badge, score) };
  });
}

/** 给整行补充评分。 */
export function applyRowRatings(
  rows: MediaRow[],
  ratings: ReadonlyMap<string, number>,
): MediaRow[] {
  if (ratings.size === 0) return rows;
  return rows.map((row) => ({
    ...row,
    items: applyRatings(row.items, ratings),
  }));
}
