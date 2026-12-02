import { config } from "./config.ts";
import {
  BGM_BATCH_SIZE,
  BGM_RATING_ENDPOINT,
  BGM_RATING_USER_AGENT,
  BGM_TIMEOUT_MS,
} from "./consts.ts";
import { postJson } from "./http.ts";
import { errorText, logError, logInfo, logWarn } from "./logger.ts";

interface BatchQueryItem {
  inputId: string;
  names: string[];
}

interface BatchQueryResult {
  inputId?: string;
  status?: string;
  rating?: {
    score?: number | null;
  } | null;
}

interface BatchQueryResponse {
  results?: BatchQueryResult[] | null;
}

/** 查询一个批次。失败由调用方吞掉，不影响列表数据。 */
async function requestChunk(
  chunk: BatchQueryItem[],
): Promise<Map<string, number>> {
  const ratings = new Map<string, number>();
  const body = await postJson(
    BGM_RATING_ENDPOINT,
    { items: chunk },
    {
      // 站点请求统一使用浏览器 UA；BGM 查询保留插件标识，便于服务端识别调用方。
      headers: { "User-Agent": BGM_RATING_USER_AGENT },
      timeoutMs: BGM_TIMEOUT_MS,
    },
  );
  const parsed = JSON.parse(body) as BatchQueryResponse;
  for (const result of parsed.results ?? []) {
    const score = result?.rating?.score;
    if (
      result?.status === "matched" &&
      result.inputId &&
      typeof score === "number" &&
      Number.isFinite(score)
    ) {
      ratings.set(result.inputId, score);
    }
  }
  return ratings;
}

/**
 * 批量查询 Bangumi 评分。评分只是增强信息：
 * 请求、解析或数据异常都只返回已取得的部分，绝不向列表调用方抛错。
 * 与 lmm-plugin 一致：跳过 AI 漫剧，查询前去掉「·泡面番」「·动态漫」后缀。
 */
export async function queryRatings(
  medias: ReadonlyArray<{ id: string; title: string }>,
): Promise<Map<string, number>> {
  const ratings = new Map<string, number>();
  try {
    if (!config.showBgmRating || medias.length === 0) return ratings;

    const seen = new Set<string>();
    const items: BatchQueryItem[] = [];
    for (const media of medias) {
      // 上游解析异常时也不能让评分逻辑影响列表。
      if (
        !media ||
        typeof media.id !== "string" ||
        typeof media.title !== "string"
      ) {
        continue;
      }
      if (seen.has(media.id)) continue;
      seen.add(media.id);
      if (media.title.endsWith("·AI漫剧")) continue;
      const name = media.title.replace(/·泡面番$/, "").replace(/·动态漫$/, "");
      items.push({ inputId: media.id, names: [name] });
    }

    const chunks: BatchQueryItem[][] = [];
    for (let offset = 0; offset < items.length; offset += BGM_BATCH_SIZE) {
      chunks.push(items.slice(offset, offset + BGM_BATCH_SIZE));
    }

    // 每个批次单独捕获失败，Promise.all 本身不会因为评分服务报错而拒绝。
    const results = await Promise.all(
      chunks.map((chunk) =>
        requestChunk(chunk).catch((error) => {
          logWarn("BGM 评分查询失败，忽略评分", {
            size: chunk.length,
            error: errorText(error),
          });
          return null;
        }),
      ),
    );

    for (const result of results) {
      if (!result) continue;
      for (const [inputId, score] of result) {
        ratings.set(inputId, score);
      }
    }

    if (ratings.size > 0) {
      logInfo("BGM 评分匹配完成", { matched: ratings.size });
    }
    return ratings;
  } catch (error) {
    // 评分服务的任何异常都不影响首页、搜索和目录的正常数据。
    logError("BGM 评分查询异常", { error: errorText(error) });
    return ratings;
  }
}

export function ratingSuffix(score: number): string {
  return `★${score.toFixed(1)}`;
}

/** 把评分写进卡片角标，已有角标时保留原内容。 */
export function withRatingBadge(
  badge: string | undefined,
  score: number | undefined,
): string | undefined {
  if (score === undefined || !Number.isFinite(score)) return badge;
  const suffix = ratingSuffix(score);
  return badge ? `${badge} · ${suffix}` : suffix;
}
