import { SourceError } from "@plugscape/sdk";
import { createCaptchaChallenge, VERIFY_PAGE_ID } from "./captcha.ts";
import { config } from "./config.ts";
import { SEARCH_RETRY_DELAY_MS, SITE_URL } from "./consts.ts";
import { md5Hex } from "./crypto.ts";
import { type HtmlDocument, parseHtml } from "./html.ts";
import { postForm, requestTextResult } from "./http.ts";
import { errorText, logInfo, logWarn, safeUrl } from "./logger.ts";
import { delay } from "./util.ts";

const SMART_VERIFY_URL = `${SITE_URL}/index.php/ajax/smart_verify`;
const VERIFY_CHECK_URL = `${SITE_URL}/index.php/ajax/verify_check`;

/** 站点用这个标题表示当前请求被身份验证页拦截。 */
export function requiresVerification(document: HtmlDocument): boolean {
  return document.title().includes("身份验证");
}

/** 站点关闭或维护时显示的提示块。 */
export function assertSiteMessage(document: HtmlDocument): void {
  const box = document.selectFirst(".mac_msg_jump");
  if (!box) return;
  const parts = [".msg_jump_tit", ".title", ".text"]
    .map((selector) => box.selectFirst(selector)?.text.trim() ?? "")
    .filter((text) => text.length > 0);
  const message = parts.join("\n") || "站点暂时不可用";
  logWarn("站点返回维护提示", { message });
  throw new SourceError("NETWORK", message);
}

function readCode(text: string): number {
  const trimmed = text.trim();
  if (/^\d+$/.test(trimmed)) {
    return Number(trimmed);
  }
  try {
    const value = JSON.parse(trimmed) as { code?: unknown };
    return typeof value.code === "number" ? value.code : -1;
  } catch {
    return -1;
  }
}

/**
 * 站点提供的自动验证接口。成功时服务端会在当前插件会话中标记已通过验证。
 * 该接口不需要验证码，失败后再让用户填写验证码。
 */
export async function trySmartVerify(): Promise<boolean> {
  if (!config.autoVerify) {
    logInfo("自动验证已关闭，直接使用验证码页面");
    return false;
  }
  const timestamp = Math.floor(Date.now() / 1000);
  try {
    const body = await postForm(SMART_VERIFY_URL, {
      smart_token: md5Hex(`${timestamp}Lmm2026@VipS3cr3t!Kx9PqZ`),
      ts: String(timestamp),
    });
    const passed = readCode(body) === 1;
    logInfo("自动验证结果", { passed });
    return passed;
  } catch (error) {
    logWarn("自动验证请求失败", { error: errorText(error) });
    return false;
  }
}

/** 提交用户填写的验证码。成功时站点会更新当前会话的验证状态。 */
export async function submitCaptcha(code: string): Promise<boolean> {
  const url = `${VERIFY_CHECK_URL}?type=search&verify=${encodeURIComponent(code)}`;
  const body = await postForm(url, {}, { referer: `${SITE_URL}/` });
  const passed = readCode(body) === 1;
  logInfo("验证码提交结果", { passed });
  return passed;
}

/**
 * 创建本次验证的挑战并抛出 AUTH_REQUIRED。
 * SDK 2.0 起的页面协议通过 pageId/args 让宿主打开插件页面，再由 getPage 按 challengeId 取图。
 */
export async function authRequired(): Promise<SourceError> {
  const challenge = await createCaptchaChallenge();
  return new SourceError("AUTH_REQUIRED", "网站需要身份验证", {
    pageId: VERIFY_PAGE_ID,
    args: { challengeId: challenge.id },
  });
}

export interface LoadedPage {
  document: HtmlDocument;
  /** 原始 HTML，供播放页正则提取 player_aaaa 等脚本变量。 */
  html: string;
  /** 跟随重定向后的地址。 */
  finalUrl: string;
}

/**
 * 请求页面并处理身份验证。
 * 需要验证时先尝试站点的自动验证接口，成功则稍后重试一次；仍被拦截时抛出
 * 携带 pageId/args 的 AUTH_REQUIRED，宿主打开验证码页面，用户提交后重试原操作。
 */
export async function loadPage(
  url: string,
  referer?: string,
): Promise<LoadedPage> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const { text, finalUrl } = await requestTextResult(url, { referer });
    const document = parseHtml(text);
    assertSiteMessage(document);
    if (!requiresVerification(document)) {
      return { document, html: text, finalUrl };
    }
    logWarn("页面需要身份验证", { url: safeUrl(url), attempt });
    if (attempt === 0 && (await trySmartVerify())) {
      logInfo("自动验证通过，等待后重试页面");
      await delay(SEARCH_RETRY_DELAY_MS);
      continue;
    }
    logWarn("仍需要验证码，打开验证页面");
    throw await authRequired();
  }
  throw await authRequired();
}
