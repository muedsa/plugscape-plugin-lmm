import type {
  MockHost,
  MockHostOptions,
  MockRequest,
  MockResponse,
} from "@plugscape/testing";
import { createTestHost } from "./dom.ts";

/** 真实网络请求的总超时；测试超时时间应大于该值。 */
const LIVE_TIMEOUT_MS = 30_000;

async function liveHttp(request: MockRequest): Promise<MockResponse> {
  const response = await fetch(request.url, {
    method: request.method,
    headers: request.headers,
    body: request.body as BodyInit | undefined,
    redirect: request.redirect,
    cache: "no-store",
    signal: AbortSignal.timeout(LIVE_TIMEOUT_MS),
  });

  const headers: Record<string, string | string[]> = {};
  response.headers.forEach((value, name) => {
    headers[name] = value;
  });
  const getSetCookie = (
    response.headers as Headers & { getSetCookie?: () => string[] }
  ).getSetCookie;
  const setCookies = getSetCookie?.call(response.headers) ?? [];
  if (setCookies.length > 0) {
    headers["set-cookie"] = setCookies;
  }

  return {
    status: response.status,
    headers,
    body: new Uint8Array(await response.arrayBuffer()),
    finalUrl: response.url,
  };
}

/**
 * 测试宿主仍然由 @plugscape/testing 提供，但 HTTP 不再返回 fixture，
 * 而是直接访问线上服务；原生 DOM 由 test/dom.ts 模拟，便于在 Node 中
 * 执行宿主返回的查询。
 */
export function createLiveHost(options: MockHostOptions = {}): MockHost {
  return createTestHost({ ...options, http: liveHttp });
}
