import type { MediaRow } from "@plugscape/sdk";
import { queryRatings } from "./bgm.ts";
import { SITE_URL } from "./consts.ts";
import { logInfo, logWarn } from "./logger.ts";
import { applyRowRatings, parseSection } from "./media.ts";
import { loadPage } from "./verify.ts";

/** 插件首页：解析站首页带标题的栏目块，并按需补充 Bangumi 评分。 */
export async function home(): Promise<{ rows: MediaRow[] }> {
  const started = Date.now();
  const { document } = await loadPage(`${SITE_URL}/`, `${SITE_URL}/`);

  let rows = document
    .select("#site-content > .container > section.pb-e-lg-40")
    .map((section, index) => parseSection(section, `home-${index + 1}`))
    .filter((row): row is MediaRow => row !== null);

  if (rows.length === 0) {
    // 模板容器层级调整时仍尝试收集所有带标题和卡片的栏目。
    logWarn("首页主栏目选择器无结果，尝试回退选择器");
    rows = document
      .select("#site-content section")
      .map((section, index) =>
        parseSection(section, `home-fallback-${index + 1}`),
      )
      .filter((row): row is MediaRow => row !== null);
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
