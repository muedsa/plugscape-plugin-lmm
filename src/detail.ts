import {
  type Episode,
  type MediaDetail,
  type PlaySource,
  SourceError,
} from "@plugscape/sdk";
import { queryRatings } from "./bgm.ts";
import { IMAGE_HEADERS, POSTER_ASPECT, SITE_URL } from "./consts.ts";
import type { HtmlElement } from "./html.ts";
import { logError, logInfo, logWarn, safeUrl } from "./logger.ts";
import { applyRowRatings, parseDetailRows } from "./media.ts";
import { absolutizeUrl, episodeNumberFromPath, toPath } from "./util.ts";
import { loadPage } from "./verify.ts";

/** 读取详情页封面，兼容图片懒加载属性。 */
function readImageSource(container: HtmlElement): string {
  const image = container.selectFirst(".module-item-pic img");
  return (
    image?.attr("data-src")?.trim() ||
    image?.attr("data-original")?.trim() ||
    image?.attr("src")?.trim() ||
    ""
  );
}

/** 解析作品详情和全部播放线路。作品 ID 使用详情页路径。 */
export async function getDetail(id: string): Promise<MediaDetail> {
  const started = Date.now();
  const path = toPath(id);
  if (!path.startsWith("/detail")) {
    logWarn("不支持的作品地址", { id: safeUrl(id) });
    throw new SourceError("NOT_FOUND", "不支持的作品地址");
  }
  const detailUrl = `${SITE_URL}${path}`;
  const { document } = await loadPage(detailUrl, `${SITE_URL}/`);

  const infoBox =
    document.selectFirst("#site-content .detail section .infobox") ??
    document.selectFirst("#site-content .detail .infobox");
  if (!infoBox) {
    logError("详情页缺少 infobox", { path });
    throw new SourceError("PARSE", "获取视频详情失败");
  }

  const title =
    infoBox
      .selectFirst(".video-info .video-info-header .page-title")
      ?.text.trim() ?? "";
  if (!title) {
    logError("详情页缺少标题", { path });
    throw new SourceError("PARSE", "获取视频标题失败");
  }

  const coverUrl = readImageSource(infoBox);
  const subtitle = infoBox
    .selectFirst(".video-info .video-info-header .video-subtitle")
    ?.text.trim();
  const tags = infoBox
    .select(".video-info .video-info-header .video-info-aux a.tag-link")
    .map((tag) => tag.text.trim())
    .filter((tag) => tag.length > 0);
  const description = infoBox
    .select(".video-info .video-info-main .video-info-items")
    .map((item) => item.text.trim())
    .filter((item) => item.length > 0)
    .join("\n");

  const playList = document.selectFirst(
    "#site-content .detail section.video-info .playlist",
  );
  if (!playList) {
    logError("详情页缺少播放列表", { path });
    throw new SourceError("PARSE", "获取播放列表失败");
  }

  const tabs = playList
    .select(
      ".module-heading .module-tab.module-player-tab .module-tab-items .module-tab-content .module-tab-item.tab-item",
    )
    .map((tab) => tab.text.trim())
    .filter((tab) => tab.length > 0);
  const playLists = playList.select(".module-list.module-player-list");
  const vodId = /\/detail\/(\d+)/.exec(path)?.[1] ?? path;
  const playSources: PlaySource[] = [];

  playLists.forEach((list, index) => {
    const name = tabs[index] ?? `线路 ${index + 1}`;
    const episodes: Episode[] = [];
    list.select(".module-blocklist a").forEach((anchor, position) => {
      const href = anchor.attr("href")?.trim() ?? "";
      if (!href) return;
      const playPath = toPath(href);
      if (!playPath.startsWith("/play")) return;
      const number = episodeNumberFromPath(playPath) ?? position + 1;
      episodes.push({
        id: playPath,
        title: anchor.text.trim() || `第${number}集`,
        index: number,
        // 不同线路的同一集共享播放进度。
        canonicalEpisodeId: `${vodId}:${number}`,
        extras: {
          playPath,
          referer: detailUrl,
        },
      });
    });
    if (episodes.length > 0) {
      playSources.push({ id: `line-${index + 1}`, name, episodes });
    }
  });

  if (playSources.length === 0) {
    logError("详情页没有可用线路", { path });
    throw new SourceError("PARSE", "获取播放列表失败");
  }

  const rows = parseDetailRows(document);
  const rowRatings = await queryRatings(rows.flatMap((row) => row.items));
  const ratedRows = applyRowRatings(rows, rowRatings);
  const detail: MediaDetail = {
    id: path,
    title,
    ...(coverUrl
      ? {
          cover: {
            url: absolutizeUrl(coverUrl, SITE_URL),
            aspect: POSTER_ASPECT,
            headers: IMAGE_HEADERS,
          },
        }
      : {}),
    ...(description ? { description } : {}),
    ...(subtitle ? { status: subtitle } : {}),
    ...(tags.length > 0 ? { tags } : {}),
    playSources,
    ...(ratedRows.length > 0 ? { rows: ratedRows } : {}),
    extras: { detailPath: path },
  };
  logInfo("详情加载完成", {
    path,
    lines: playSources.length,
    episodes: playSources.reduce(
      (total, source) => total + source.episodes.length,
      0,
    ),
    rows: ratedRows.length,
    ms: Date.now() - started,
  });
  return detail;
}
