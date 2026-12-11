import {
  type Episode,
  type MediaDetail,
  type MediaRow,
  type PlaySource,
  SourceError,
} from "@plugscape/sdk";
import { queryBgmMatches, queryRatings, ratingSuffix } from "./bgm.ts";
import { config } from "./config.ts";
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

/** 详情页副标题/别名行中的分隔符；斜杠只在带空格时视为分隔，避免拆开 Fate/Zero。 */
const ALIAS_SEPARATOR = /\s*(?:、|;|；|\||,|，)\s*|\s+\/\s+/;
/** 这些副标题是更新状态而不是作品别名。 */
const STATUS_TEXT = /^(?:更新至|全\d|HD|TC|BD|已完结|完结|连载|第\d+[集话])/i;
const ALIAS_LABEL = /^(?:别名|其他名称|又名|原名)\s*[:：]\s*/;
/** 站点用「暂无」占位，这类字段不进入详情展示。 */
const EMPTY_FIELD_VALUE = "暂无";

/**
 * 详情页把多个叫法放在 video-subtitle 或「别名」信息行里，例如
 * 「斗破苍穹·双帝之战 / Battle Through the Heavens」。全部提交给 BGM，
 * 命中率会明显高于只查主标题。
 */
function aliasesOf(
  title: string,
  subtitle: string,
  descriptions: readonly string[],
): string[] {
  const aliases: string[] = [];
  const seen = new Set([title]);
  const add = (raw: string): void => {
    const name = cleanText(raw).replace(ALIAS_LABEL, "");
    if (
      !name ||
      name === EMPTY_FIELD_VALUE ||
      seen.has(name) ||
      STATUS_TEXT.test(name)
    ) {
      return;
    }
    seen.add(name);
    aliases.push(name);
  };

  for (const part of subtitle.split(ALIAS_SEPARATOR)) add(part);
  for (const line of descriptions) {
    if (!/^(?:别名|其他名称|又名|原名)/.test(line)) continue;
    for (const part of line.replace(ALIAS_LABEL, "").split(ALIAS_SEPARATOR)) {
      add(part);
    }
  }
  return aliases;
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
  const rawSubtitle = cleanText(info.subtitle);
  const subtitle =
    rawSubtitle && rawSubtitle !== EMPTY_FIELD_VALUE ? rawSubtitle : undefined;
  const tags = [
    ...new Set(
      asRows<TextRow>(info.tags)
        .map((tag) => cleanText(tag.text))
        .filter((tag) => tag.length > 0 && tag !== EMPTY_FIELD_VALUE),
    ),
  ];
  const descriptionItems = asRows<TextRow>(info.descriptions)
    .map((item) => cleanText(item.text))
    .filter((item) => item.length > 0);

  // 详情信息行形如「声优：…」「上映：…」，按标签拆出需要的字段。
  const infoFields = new Map<string, string>();
  for (const item of descriptionItems) {
    const match = /^([^：:]+)[：:]\s*(.*)$/.exec(item);
    if (!match) continue;
    const label = match[1].trim();
    const value = match[2].trim();
    if (
      label &&
      value &&
      value !== EMPTY_FIELD_VALUE &&
      !infoFields.has(label)
    ) {
      infoFields.set(label, value);
    }
  }

  // 简介只保留声优和剧情，其余信息改放到 status 或 tags。
  const description = ["声优", "剧情"]
    .map((label) => {
      const value = infoFields.get(label);
      return value ? `${label}：${value}` : "";
    })
    .filter((item) => item.length > 0)
    .join("\n");
  const aliases = aliasesOf(title, subtitle ?? "", descriptionItems);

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

  // 即使关闭评分显示，也要查询一次 BGM：subject.nameCn 能显著改善弹幕匹配。
  const bgm = (
    await queryBgmMatches([{ id: vodId, title, aliases }], {
      respectSetting: false,
    })
  ).get(vodId);
  const matchTitle = bgm?.nameCn ?? title;
  // 弹幕匹配先试主标题，再按顺序回退别名；改用 BGM 名称后站点主标题仍保留为别名。
  const matchAliases = [
    ...new Set([title, ...aliases, bgm?.name ?? ""]),
  ].filter((name) => name.length > 0 && name !== matchTitle);
  if (bgm) {
    logInfo("BGM 详情匹配完成", {
      vodId,
      aliases: aliases.length,
      nameCn: bgm.nameCn ?? "",
      score: bgm.score ?? 0,
    });
  }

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
            title: matchTitle,
            episode: number,
            db: "anime",
            ...(matchAliases.length > 0 ? { aliases: matchAliases } : {}),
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
  // 详情契约没有独立评分字段，评分接在状态文字后面显示。
  const statusText = [
    ...new Set(
      [
        subtitle ?? "",
        infoFields.get("上映") ?? "",
        infoFields.get("集数") ?? "",
        infoFields.get("片长") ?? "",
        config.showBgmRating && bgm?.score !== undefined
          ? ratingSuffix(bgm.score)
          : "",
      ].filter((item) => item.length > 0),
    ),
  ].join(" | ");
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
    ...(statusText ? { status: statusText } : {}),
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
