import {
  type Episode,
  type MediaDetail,
  type MediaRow,
  type PlaySource,
  SourceError,
} from "@plugscape/sdk";
import { queryRatings } from "./bgm.ts";
import {
  CARD_ASPECT,
  IMAGE_HEADERS,
  POSTER_ASPECT,
  SITE_URL,
} from "./consts.ts";
import { logError, logInfo, logWarn, safeUrl } from "./logger.ts";
import {
  applyRowRatings,
  asRows,
  type CardRow,
  cardsFromRows,
  cleanText,
  type SectionRow,
  sectionFromRow,
  type TextRow,
} from "./media.ts";
import { DETAIL_QUERY } from "./queries.ts";
import { absolutizeUrl, episodeNumberFromPath, toPath } from "./util.ts";
import { loadPage } from "./verify.ts";

interface InfoRow {
  title?: string | null;
  subtitle?: string | null;
  cover?: string | null;
  tags?: unknown;
  descriptions?: unknown;
}

interface EpisodeRow {
  href?: string | null;
  text?: string | null;
}

interface LineRow {
  episodes?: unknown;
}

interface PlaylistRow {
  tabs?: unknown;
  lines?: unknown;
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
  const { data } = await loadPage(detailUrl, `${SITE_URL}/`, DETAIL_QUERY);

  const info = asRows<InfoRow>(data.info)[0];
  if (!info) {
    logError("详情页缺少 infobox", { path });
    throw new SourceError("PARSE", "获取视频详情失败");
  }

  const title = cleanText(info.title);
  if (!title) {
    logError("详情页缺少标题", { path });
    throw new SourceError("PARSE", "获取视频标题失败");
  }

  const coverUrl = cleanText(info.cover);
  const subtitle = cleanText(info.subtitle) || undefined;
  const tags = asRows<TextRow>(info.tags)
    .map((tag) => cleanText(tag.text))
    .filter((tag) => tag.length > 0);
  const description = asRows<TextRow>(info.descriptions)
    .map((item) => cleanText(item.text))
    .filter((item) => item.length > 0)
    .join("\n");

  const playlist = asRows<PlaylistRow>(data.playlist)[0];
  if (!playlist) {
    logError("详情页缺少播放列表", { path });
    throw new SourceError("PARSE", "获取播放列表失败");
  }

  const tabs = asRows<TextRow>(playlist.tabs)
    .map((tab) => cleanText(tab.text))
    .filter((tab) => tab.length > 0);
  const lines = asRows<LineRow>(playlist.lines);
  const vodId = /\/detail\/(\d+)/.exec(path)?.[1] ?? path;
  const playSources: PlaySource[] = [];

  lines.forEach((line, index) => {
    const name = tabs[index] ?? `线路 ${index + 1}`;
    const episodes: Episode[] = [];
    asRows<EpisodeRow>(line.episodes).forEach((row, position) => {
      const href = cleanText(row.href);
      if (!href) return;
      const playPath = toPath(href);
      if (!playPath.startsWith("/play")) return;
      const number = episodeNumberFromPath(playPath) ?? position + 1;
      episodes.push({
        id: playPath,
        title: cleanText(row.text) || `第${number}集`,
        index: number,
        // 不同线路的同一集共享播放进度。
        canonicalEpisodeId: `${vodId}:${number}`,
        danmaku: {
          type: "dandanplay",
          match: {
            title,
            episode: number,
            db: "anime",
          },
        },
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

  const rows: MediaRow[] = [];
  for (const row of asRows<SectionRow>(data.rows)) {
    const mapped = sectionFromRow(row, `detail-row-${rows.length + 1}`);
    if (mapped) rows.push(mapped);
  }
  const sidebarCards = cardsFromRows(asRows<CardRow>(data.sidebar));
  if (sidebarCards.length > 0) {
    rows.push({
      id: "detail-related",
      title: "推荐",
      layout: "wide",
      aspect: CARD_ASPECT,
      items: sidebarCards,
    });
  }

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
