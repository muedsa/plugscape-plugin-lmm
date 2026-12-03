import type { MediaRow } from "@plugscape/sdk";
import { queryRatings } from "./bgm.ts";
import { SITE_URL } from "./consts.ts";
import { logInfo, logWarn } from "./logger.ts";
import {
  applyRowRatings,
  asRows,
  type SectionRow,
  sectionFromRow,
} from "./media.ts";
import { HOME_QUERY } from "./queries.ts";
import { loadPage } from "./verify.ts";

function buildRows(rows: readonly SectionRow[], prefix: string): MediaRow[] {
  return rows
    .map((row, index) => sectionFromRow(row, `${prefix}-${index + 1}`))
    .filter((row): row is MediaRow => row !== null);
}

/** 插件首页：解析站首页带标题的栏目块，并按需补充 Bangumi 评分。 */
export async function home(): Promise<{ rows: MediaRow[] }> {
  const started = Date.now();
  const { data } = await loadPage(`${SITE_URL}/`, `${SITE_URL}/`, HOME_QUERY);

  let rows = buildRows(asRows<SectionRow>(data.rows), "home");

  if (rows.length === 0) {
    // 模板容器层级调整时仍使用同一响应里的回退查询结果。
    logWarn("首页主栏目选择器无结果，尝试回退选择器");
    rows = buildRows(asRows<SectionRow>(data.fallbackRows), "home-fallback");
  }

  if (rows.length === 0) {
    logWarn("首页未解析到栏目");
    return { rows: [] };
  }

  const ratings = await queryRatings(rows.flatMap((row) => row.items));
  const ratedRows = applyRowRatings(rows, ratings);
  logInfo("首页加载完成", {
    rows: ratedRows.length,
    items: ratedRows.reduce((total, row) => total + row.items.length, 0),
    ms: Date.now() - started,
  });
  return { rows: ratedRows };
}
