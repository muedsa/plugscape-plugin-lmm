import {
  binary,
  type Episode,
  type PlaybackDescriptor,
  SourceError,
  type StreamKind,
} from "@plugscape/sdk";
import {
  CHROME_USER_AGENT,
  PLAY_KEYS,
  PLAYER_CONFIG_MAP,
  SITE_URL,
  YUN_SITE,
} from "./consts.ts";
import {
  aes128CbcDecryptPkcs7,
  base64Decode,
  normalizeBase64Input,
  utf8Decode,
} from "./crypto.ts";
import { postForm, requestTextResult } from "./http.ts";
import { errorText, logError, logInfo, logWarn } from "./logger.ts";
import { asRows } from "./media.ts";
import { PLAY_QUERY } from "./queries.ts";
import { absolutizeUrl, delay, toPath } from "./util.ts";
import { loadPage } from "./verify.ts";

interface PlayerAAAA {
  flag?: string;
  encrypt?: number;
  url?: string;
  url_next?: string;
  from?: string;
  server?: string;
}

const PLAYER_AAAA_REGEX = /var\s+player_aaaa\s*=\s*(\{[\s\S]*?\})\s*<\/script>/;
const POST_API_REGEX =
  /\$\.post\("([^"]*)",\s*\{\s*"vid"\s*:\s*vid\s*,\s*"t"\s*:\s*t\s*,\s*"token"\s*:\s*getc\(token\)\s*,\s*"act"\s*:\s*act\s*,\s*"play"\s*:\s*play\s*\}/;
const POST_VID_REGEX = /var\s+vid\s*=\s*"([^"]*)";/;
const POST_T_REGEX = /var\s+t\s*=\s*"([^"]*)";/;
const POST_TOKEN_REGEX = /var\s+token\s*=\s*"([^"]*)";/;
const POST_ACT_REGEX = /var\s+act\s*=\s*"([^"]*)";/;
const POST_PLAY_REGEX = /var\s+play\s*=\s*"([^"]*)";/;

interface VxdevResponse {
  code?: number;
  msg?: string;
  ext?: string;
  referer?: string;
  url?: string;
}

function pathnameOf(value: string): string {
  try {
    return new URL(value).pathname;
  } catch {
    return value.split("?")[0] ?? value;
  }
}

/** 播放请求统一使用同一套浏览器请求头；referer 为可选项。 */
function streamHeaders(referer?: string): Record<string, string> {
  return referer
    ? { Referer: referer, "User-Agent": CHROME_USER_AGENT }
    : { "User-Agent": CHROME_USER_AGENT };
}

function kindOf(value: string): StreamKind {
  const path = pathnameOf(value).toLowerCase();
  if (path.endsWith(".m3u8")) return "hls";
  if (path.endsWith(".mp4")) return "mp4";
  if (path.endsWith(".flv")) return "flv";
  if (path.endsWith(".mpd")) return "dash";
  return "other";
}

interface ScriptRow {
  html?: string | null;
}

/** 播放页把 player_aaaa 内嵌在 script 中，字段与 MacCMS 播放器一致。 */
function readPlayerAAAA(scripts: readonly ScriptRow[]): PlayerAAAA {
  const html = scripts
    .map((script) => script.html ?? "")
    .filter((script) => script.length > 0)
    .join("\n");
  const raw = PLAYER_AAAA_REGEX.exec(html)?.[1];
  if (!raw) {
    throw new SourceError("PARSE", "解析播放地址失败：缺少 player_aaaa");
  }
  try {
    return JSON.parse(raw) as PlayerAAAA;
  } catch {
    throw new SourceError(
      "PARSE",
      "解析播放地址失败：player_aaaa 不是有效 JSON",
    );
  }
}

async function decodeBase64Field(value: string | undefined): Promise<string> {
  if (!value) return "";
  try {
    return await binary.transform(normalizeBase64Input(value), [
      { op: "base64Decode" },
      { op: "decodeText", encoding: "utf-8" },
    ] as const);
  } catch {
    throw new SourceError("PARSE", "播放地址解码失败");
  }
}

/** 直接可播放的 mp4/m3u8 地址，或带查询串的 m3u8 地址。 */
function directDescriptor(
  player: PlayerAAAA,
  playPageUrl: string,
): PlaybackDescriptor | null {
  const raw = player.url?.trim() ?? "";
  if (!raw) return null;

  const absolute = absolutizeUrl(raw, playPageUrl);
  const path = pathnameOf(absolute).toLowerCase();
  if (path.endsWith(".mp4") || path.endsWith(".m3u8")) {
    return {
      url: absolute,
      kind: path.endsWith(".m3u8") ? "hls" : "mp4",
      headers: streamHeaders(playPageUrl),
    };
  }

  const hlsMatch = /\.m3u8&/i.exec(raw);
  if (hlsMatch) {
    const trimmed = absolutizeUrl(
      raw.slice(0, hlsMatch.index + ".m3u8".length),
      playPageUrl,
    );
    return { url: trimmed, kind: "hls", headers: streamHeaders(playPageUrl) };
  }
  return null;
}

async function decryptToken(token: string): Promise<string> {
  // token 只解一次 Base64，多组候选密钥复用同一份密文。
  let ciphertext: Uint8Array;
  try {
    ciphertext = await base64Decode(token);
  } catch {
    throw new SourceError("PARSE", "解析播放地址失败：token 解密失败");
  }
  for (const [key, iv] of PLAY_KEYS) {
    try {
      return utf8Decode(await aes128CbcDecryptPkcs7(ciphertext, key, iv));
    } catch {
      // 尝试下一组密钥。
    }
  }
  throw new SourceError("PARSE", "解析播放地址失败：token 解密失败");
}

/**
 * 云解析站点返回的中间页把播放参数写进脚本，并使用 $.post 请求接口。
 * 返回 null 表示页面里没有可用的接口，调用方应退回原始地址。
 */
async function resolveFromPostApi(
  iframeUrl: string,
  html: string,
): Promise<PlaybackDescriptor | null> {
  const apiPath = POST_API_REGEX.exec(html)?.[1];
  if (!apiPath) return null;

  const vid = POST_VID_REGEX.exec(html)?.[1];
  const t = POST_T_REGEX.exec(html)?.[1];
  const token = POST_TOKEN_REGEX.exec(html)?.[1];
  const act = POST_ACT_REGEX.exec(html)?.[1];
  const play = POST_PLAY_REGEX.exec(html)?.[1];
  if (!vid || !t || !token || !act || !play) {
    throw new SourceError("PARSE", "解析播放地址失败：缺少播放参数");
  }

  const decryptedToken = await decryptToken(token);
  let apiUrl: string;
  try {
    apiUrl = new URL(apiPath, iframeUrl).href;
  } catch {
    throw new SourceError("PARSE", "解析播放地址失败：接口地址无效");
  }

  const body = await postForm(
    apiUrl,
    { vid, t, token: decryptedToken, act, play },
    { referer: iframeUrl },
  );

  let response: VxdevResponse;
  try {
    response = JSON.parse(body) as VxdevResponse;
  } catch {
    throw new SourceError("PARSE", "解析播放地址失败：接口返回非 JSON");
  }

  if (response.code !== 200) {
    throw new SourceError(
      "PARSE",
      `解析播放地址失败：${response.msg ?? response.code}`,
    );
  }
  if (response.ext === "link") {
    throw new SourceError("PARSE", "解析播放地址失败：线路暂不可用");
  }
  if (!response.url) {
    throw new SourceError("PARSE", "解析播放地址失败：接口未返回地址");
  }

  return {
    url: absolutizeUrl(response.url, iframeUrl),
    kind: kindOf(response.url),
    headers: streamHeaders(
      response.referer === "never" ? undefined : iframeUrl,
    ),
  };
}

async function resolveViaYun(
  player: PlayerAAAA,
  playPageUrl: string,
): Promise<PlaybackDescriptor | null> {
  const template = PLAYER_CONFIG_MAP[player.from ?? ""];
  if (!template) return null;
  const target = template
    .replace("{yunSite}", YUN_SITE)
    .replace("{url}", player.url ?? "")
    .replace("{referer}", playPageUrl);

  await delay(200);
  const { text, finalUrl } = await requestTextResult(target, {
    referer: playPageUrl,
  });
  return resolveFromPostApi(finalUrl, text);
}

/** 解析剧集播放地址：先看内嵌地址，再走云解析接口，最后退回原始页面地址。 */
export async function resolvePlay(
  episode: Episode,
): Promise<PlaybackDescriptor> {
  const started = Date.now();
  const playPath = toPath(episode.extras?.playPath ?? episode.id);
  if (!playPath.startsWith("/play")) {
    logWarn("不支持的播放地址", { playPath });
    throw new SourceError("NOT_FOUND", "不支持的播放地址");
  }

  const playPageUrl = `${SITE_URL}${playPath}`;
  const referer = episode.extras?.referer ?? `${SITE_URL}/`;
  logInfo("开始解析播放地址", {
    playPath,
    hasReferer: Boolean(episode.extras?.referer),
  });

  const { data } = await loadPage(playPageUrl, referer, PLAY_QUERY);
  let player: PlayerAAAA;
  try {
    player = readPlayerAAAA(asRows<ScriptRow>(data.scripts));
  } catch (error) {
    logError("解析播放页失败", {
      playPath,
      error: errorText(error),
    });
    throw error;
  }

  if (Number(player.encrypt) === 2) {
    // 只解本集地址；url_next 没有消费方，损坏也不该影响本集播放。
    player = { ...player, url: await decodeBase64Field(player.url) };
  }
  logInfo("播放页解析完成", {
    from: player.from ?? "",
    encrypted: Number(player.encrypt) === 2,
  });

  const direct = directDescriptor(player, playPageUrl);
  if (direct) {
    logInfo("播放地址解析完成", {
      source: "direct",
      kind: direct.kind,
      from: player.from ?? "",
      ms: Date.now() - started,
    });
    return direct;
  }

  try {
    const resolved = await resolveViaYun(player, playPageUrl);
    if (resolved) {
      logInfo("播放地址解析完成", {
        source: "yun",
        kind: resolved.kind,
        from: player.from ?? "",
        ms: Date.now() - started,
      });
      return resolved;
    }
    logWarn("云解析未返回地址，使用原始播放地址", {
      from: player.from ?? "",
    });
  } catch (error) {
    // 云解析失败时仍把原始地址交给宿主，与 lmm-plugin 的嗅探回退保持一致。
    logWarn("云解析失败，改用原始播放地址", {
      from: player.from ?? "",
      error: errorText(error),
    });
  }

  if (!player.url) {
    logError("播放页没有可用地址", { playPath });
    throw new SourceError("PARSE", "解析播放地址失败：未获取到地址");
  }
  const fallback: PlaybackDescriptor = {
    url: absolutizeUrl(player.url, playPageUrl),
    kind: kindOf(player.url),
    headers: streamHeaders(playPageUrl),
  };
  logInfo("播放地址解析完成", {
    source: "fallback",
    kind: fallback.kind,
    ms: Date.now() - started,
  });
  return fallback;
}
