import type { MediaRow, MediaSummary } from "@plugscape/sdk";
import { withRatingBadge } from "./bgm.ts";
import { CARD_ASPECT, IMAGE_HEADERS, SITE_URL } from "./consts.ts";
import type { HtmlElement } from "./html.ts";
import { absolutizeUrl, toPath } from "./util.ts";

/** 只需要查询能力的容器，`HtmlDocument` 和 `HtmlElement` 都满足。 */
export interface HtmlQueryable {
  select(selector: string): HtmlElement[];
  selectFirst(selector: string): HtmlElement | null;
}

/**
 * 解析 MacCMS 模板中的作品卡片。
 * 作品 ID 使用详情页路径，跨站点域名变化后收藏和播放记录仍然匹配。
 */
export function parseCards(scope: HtmlQueryable): MediaSummary[] {
  const cards: MediaSummary[] = [];
  const seen = new Set<string>();
  for (const box of scope.select(".video-img-box")) {
    const link = box.selectFirst(".detail h6 a");
    const href = link?.attr("href")?.trim() ?? "";
    const title = link?.text.trim() ?? "";
    if (!href || !title) continue;

    const id = toPath(href);
    if (!id || seen.has(id)) continue;
    seen.add(id);

    const image = box.selectFirst(".img-box img");
    const coverUrl =
      image?.attr("data-src") ??
      image?.attr("data-original") ??
      image?.attr("src") ??
      "";
    const subtitle = box
      .selectFirst(".img-box a .absolute-bottom-right .label")
      ?.text.trim();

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

/** 解析一个带标题的栏目块。没有标题或卡片时返回 null。 */
export function parseSection(
  section: HtmlQueryable,
  id: string,
): MediaRow | null {
  const title =
    section.selectFirst(".title-with-more .title-box .h3-md")?.text.trim() ??
    "";
  const items = parseCards(section);
  if (!title || items.length === 0) return null;
  return {
    id,
    title,
    layout: "wide",
    aspect: CARD_ASPECT,
    items,
  };
}

/** 解析详情页下方的推荐栏目。 */
export function parseDetailRows(document: HtmlQueryable): MediaRow[] {
  const rows: MediaRow[] = [];
  const sections = document
    .select("#site-content .detail section")
    .filter((section) => section.selectFirst(".title-with-more") !== null);
  sections.forEach((section, index) => {
    const row = parseSection(section, `detail-row-${index + 1}`);
    if (row) rows.push(row);
  });

  const sidebar = document.selectFirst("#site-content .detail .right-sidebar");
  if (sidebar) {
    const cards = parseCards(sidebar);
    if (cards.length > 0) {
      rows.push({
        id: "detail-related",
        title: "推荐",
        layout: "wide",
        aspect: CARD_ASPECT,
        items: cards,
      });
    }
  }
  return rows;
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
