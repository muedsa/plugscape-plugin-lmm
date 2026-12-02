import {
  type PageEvent,
  type PageResult,
  type PageSpec,
  SourceError,
} from "@plugscape/sdk";
import {
  captchaPage,
  createCaptchaChallenge,
  deleteCaptchaChallenge,
  getCaptchaChallenge,
  VERIFY_PAGE_ID,
} from "./captcha.ts";
import { errorText, logInfo, logWarn } from "./logger.ts";
import { submitCaptcha } from "./verify.ts";

export interface PageContext {
  settings: Record<string, string>;
}

/**
 * 返回验证码页面。AUTH_REQUIRED 会带 args.challengeId，
 * 宿主据此打开本次挑战；用户从插件入口直接进入时则新建一张图片。
 */
export async function getPage(
  pageId: string,
  args: Record<string, string> = {},
  _context?: PageContext,
): Promise<PageSpec> {
  if (pageId !== VERIFY_PAGE_ID) {
    logWarn("请求未知页面", { pageId });
    throw new SourceError("NOT_FOUND", `未知页面：${pageId}`);
  }

  const expected = args?.challengeId ?? "";
  const existing = getCaptchaChallenge(expected);
  if (existing) return captchaPage(existing);

  const challenge = await createCaptchaChallenge();
  if (expected) {
    logWarn("验证码挑战已失效，重新创建", { expected });
  }
  return captchaPage(
    challenge,
    expected ? "验证码已刷新，请重新输入" : undefined,
  );
}

export async function handlePageEvent(
  pageId: string,
  event: PageEvent,
): Promise<PageResult> {
  if (pageId !== VERIFY_PAGE_ID) {
    logWarn("收到未知页面的操作", { pageId, actionId: event.actionId });
    throw new SourceError("NOT_FOUND", `未知页面：${pageId}`);
  }

  const challengeId = event.state?.challengeId ?? "";
  const current = getCaptchaChallenge(challengeId);

  if (event.actionId === "refresh") {
    const challenge = await createCaptchaChallenge();
    deleteCaptchaChallenge(challengeId);
    logInfo("刷新验证码", { challengeId: challenge.id });
    return { type: "update", page: captchaPage(challenge) };
  }

  if (event.actionId !== "submit") {
    logWarn("验证码页面收到未知操作", { actionId: event.actionId });
    throw new SourceError("NOT_FOUND", `未知操作：${event.actionId}`);
  }

  const code = (event.values?.code ?? "").trim();
  if (!code) {
    const challenge = current ?? (await createCaptchaChallenge());
    logWarn("验证码为空");
    return {
      type: "update",
      page: captchaPage(challenge, "请输入验证码"),
    };
  }

  if (!current) {
    const challenge = await createCaptchaChallenge();
    logWarn("验证码挑战不存在或已过期", { challengeId });
    return {
      type: "update",
      page: captchaPage(challenge, "验证码已过期，请重新输入"),
    };
  }

  try {
    const passed = await submitCaptcha(code);
    if (passed) {
      deleteCaptchaChallenge(current.id);
      logInfo("验证通过，关闭验证码页面");
      return { type: "close" };
    }
  } catch (error) {
    logWarn("提交验证码失败", { error: errorText(error) });
    return {
      type: "update",
      page: captchaPage(current, "提交验证失败，请稍后重试"),
    };
  }

  const challenge = await createCaptchaChallenge();
  deleteCaptchaChallenge(current.id);
  logWarn("验证码未通过，刷新验证码");
  return {
    type: "update",
    page: captchaPage(challenge, "验证码错误或已过期，请重新输入"),
  };
}
