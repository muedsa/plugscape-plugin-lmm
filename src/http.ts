import {
  type HttpRequestInit,
  type HttpResponse,
  http,
  SourceError,
} from "@plugscape/sdk";
import { CHROME_USER_AGENT, REQUEST_TIMEOUT_MS, SEC_CH_UA } from "./consts.ts";
import { errorText, logError, logWarn, safeUrl } from "./logger.ts";

export interface RequestOptions {
  referer?: string;
  headers?: Record<string, string>;
  timeoutMs?: number;
}

function buildHeaders(options: RequestOptions): Record<string, string> {
  const headers: Record<string, string> = {
    "User-Agent": CHROME_USER_AGENT,
    Accept:
      "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
    "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
    "Cache-Control": "no-cache",
    Pragma: "no-cache",
    Priority: "u=0, i",
    "Sec-Ch-Ua": SEC_CH_UA,
    "Sec-Ch-Ua-Platform": '"Windows"',
    "Upgrade-Insecure-Requests": "1",
    ...options.headers,
  };
  if (options.referer) {
    headers.Referer = options.referer;
  }
  return headers;
}

/** 生成普通请求和 fetchDom 共用的请求参数。 */
export function buildRequestOptions(options: RequestOptions = {}): {
  headers: Record<string, string>;
  timeoutMs: number;
} {
  return {
    headers: buildHeaders(options),
    timeoutMs: options.timeoutMs ?? REQUEST_TIMEOUT_MS,
  };
}

function statusError(status: number, url: string): SourceError {
  return new SourceError(
    "NETWORK",
    `请求失败[status:${status}]：${safeUrl(url)}`,
  );
}

/** 统一发起请求，网络层异常写入宿主日志后再抛出。 */
async function execute(
  url: string,
  init: HttpRequestInit,
): Promise<HttpResponse> {
  try {
    return await http.fetch(url, init);
  } catch (error) {
    logError("网络请求失败", {
      url: safeUrl(url),
      error: errorText(error),
    });
    throw error;
  }
}

/** 非 2xx 状态写入日志并抛出 NETWORK 错误，供 fetchDom 等入口复用。 */
export function assertHttpStatus(status: number, url: string): void {
  if (status >= 200 && status < 300) return;
  logWarn("请求返回异常状态", {
    status,
    url: safeUrl(url),
  });
  throw statusError(status, url);
}

function checkStatus(response: HttpResponse, url: string): void {
  assertHttpStatus(response.status, url);
}

export interface TextResult {
  text: string;
  /** 跟随重定向后的最终地址，用于解析相对接口路径和生成 Referer。 */
  finalUrl: string;
}

/** 请求文本页面，非 2xx 状态抛出 NETWORK 错误。 */
export async function requestText(
  url: string,
  options: RequestOptions = {},
): Promise<string> {
  return (await requestTextResult(url, options)).text;
}

/** 请求文本页面并保留最终地址。 */
export async function requestTextResult(
  url: string,
  options: RequestOptions = {},
): Promise<TextResult> {
  const request = buildRequestOptions(options);
  const response = await execute(url, {
    ...request,
    responseType: "text",
  });
  checkStatus(response, url);
  return { text: response.text ?? "", finalUrl: response.finalUrl || url };
}

/** 请求二进制内容，例如验证码图片。 */
export async function requestBytes(
  url: string,
  options: RequestOptions = {},
): Promise<{ bytes: Uint8Array; contentType: string }> {
  const request = buildRequestOptions(options);
  const response = await execute(url, {
    ...request,
    responseType: "bytes",
  });
  checkStatus(response, url);
  const contentType = Object.entries(response.headers).find(
    ([name]) => name.toLowerCase() === "content-type",
  )?.[1];
  return {
    bytes: response.bytes ?? new Uint8Array(0),
    contentType: contentType ?? "",
  };
}

/** 提交 application/x-www-form-urlencoded 表单。 */
export async function postForm(
  url: string,
  fields: Record<string, string>,
  options: RequestOptions = {},
): Promise<string> {
  const body = Object.entries(fields)
    .map(
      ([key, value]) =>
        `${encodeURIComponent(key)}=${encodeURIComponent(value)}`,
    )
    .join("&");
  const request = buildRequestOptions(options);
  const response = await execute(url, {
    ...request,
    method: "POST",
    headers: {
      ...request.headers,
      "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
      "X-Requested-With": "XMLHttpRequest",
    },
    body,
    responseType: "text",
  });
  checkStatus(response, url);
  return response.text ?? "";
}

/** 提交 JSON，用于 Bangumi 评分批量查询。 */
export async function postJson(
  url: string,
  payload: unknown,
  options: RequestOptions = {},
): Promise<string> {
  const request = buildRequestOptions(options);
  const response = await execute(url, {
    ...request,
    method: "POST",
    headers: {
      ...request.headers,
      "Content-Type": "application/json; charset=UTF-8",
      Accept: "application/json",
    },
    body: JSON.stringify(payload),
    responseType: "text",
  });
  checkStatus(response, url);
  return response.text ?? "";
}
