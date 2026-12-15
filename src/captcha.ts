import { type PageSpec, SourceError } from "@plugscape/sdk";
import { SITE_URL } from "./consts.ts";
import { base64Encode } from "./crypto.ts";
import { requestBytes } from "./http.ts";
import { logError, logInfo, logWarn } from "./logger.ts";

export const VERIFY_PAGE_ID = "verify";

const VERIFY_IMAGE_URL = `${SITE_URL}/index.php/verify/index.html?`;
/** 验证码挑战的有效期，避免页面长时间停留后继续使用旧图片。 */
const CHALLENGE_TTL_MS = 10 * 60 * 1000;
/** 同时保留的挑战数量上限，防止频繁刷新累积 data URL。 */
const MAX_CHALLENGES = 8;

export interface CaptchaChallenge {
  id: string;
  imageUrl: string;
  mime: string;
  createdAt: number;
}

const challenges = new Map<string, CaptchaChallenge>();
let challengeSequence = 0;

function nextChallengeId(): string {
  challengeSequence += 1;
  return `${Date.now().toString(36)}-${challengeSequence.toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 8)}`;
}

function pruneChallenges(now: number): void {
  for (const [id, challenge] of challenges) {
    if (now - challenge.createdAt > CHALLENGE_TTL_MS) {
      challenges.delete(id);
    }
  }
  while (challenges.size >= MAX_CHALLENGES) {
    const oldest = challenges.keys().next().value;
    if (!oldest) break;
    challenges.delete(oldest);
  }
}

function sniffImageMime(bytes: Uint8Array, contentType: string): string {
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return "image/png";
  }
  if (
    bytes.length >= 3 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  ) {
    return "image/jpeg";
  }
  if (
    bytes.length >= 6 &&
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46
  ) {
    return "image/gif";
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }
  const normalized = contentType.split(";")[0]?.trim().toLowerCase() ?? "";
  return normalized.startsWith("image/") ? normalized : "";
}

/**
 * 取一张新的验证码图片，并把图片与会话中的挑战 ID 绑定。
 * 图片用插件自己的 Cookie 会话请求，再以 data URL 交给宿主页面显示，
 * 避免图片加载器丢失站点会话。
 */
export async function createCaptchaChallenge(): Promise<CaptchaChallenge> {
  const { bytes, contentType } = await requestBytes(VERIFY_IMAGE_URL, {
    referer: `${SITE_URL}/`,
  });
  const mime = sniffImageMime(bytes, contentType);
  if (!mime || bytes.length === 0) {
    logError("验证码图片无效", { bytes: bytes.length, contentType });
    throw new SourceError("NETWORK", "获取验证码图片失败，请稍后重试");
  }

  const now = Date.now();
  pruneChallenges(now);
  const imageUrl = `data:${mime};base64,${await base64Encode(bytes)}`;
  const challenge: CaptchaChallenge = {
    id: nextChallengeId(),
    imageUrl,
    mime,
    createdAt: now,
  };
  challenges.set(challenge.id, challenge);
  logInfo("验证码图片获取成功", {
    bytes: bytes.length,
    mime,
    challengeId: challenge.id,
  });
  return challenge;
}

/** 读取挑战并检查有效期；不存在或已过期返回 null。 */
export function getCaptchaChallenge(
  challengeId: string,
): CaptchaChallenge | null {
  if (!challengeId) return null;
  const challenge = challenges.get(challengeId);
  if (!challenge) return null;
  if (Date.now() - challenge.createdAt > CHALLENGE_TTL_MS) {
    challenges.delete(challengeId);
    logWarn("验证码挑战已过期", { challengeId });
    return null;
  }
  return challenge;
}

export function deleteCaptchaChallenge(challengeId: string): void {
  if (challengeId) challenges.delete(challengeId);
}

/** 生成宿主验证码页面，state 用于把提交动作绑定回本次挑战。 */
export function captchaPage(
  challenge: CaptchaChallenge,
  status?: string,
): PageSpec {
  return {
    id: VERIFY_PAGE_ID,
    type: "captcha",
    title: "身份验证",
    description:
      "路漫漫要求完成身份验证后才能搜索和浏览目录。请输入下方图片中的验证码。",
    imageUrl: challenge.imageUrl,
    ...(status ? { status } : {}),
    fields: [
      {
        key: "code",
        label: "验证码",
        type: "text",
        required: true,
        placeholder: "输入图片中的字符",
      },
    ],
    actions: [
      { id: "submit", label: "验证", style: "primary" },
      { id: "refresh", label: "换一张", validate: false },
    ],
    state: { challengeId: challenge.id },
  };
}
