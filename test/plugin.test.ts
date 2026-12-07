import assert from "node:assert/strict";
import type {
  ChannelContent,
  MediaDetail,
  MediaRow,
  PageSpec,
  PlaybackDescriptor,
  SearchResult,
} from "@plugscape/sdk";
import { SourceError } from "@plugscape/sdk";
import type { MockRequest, MockResponse } from "@plugscape/testing";
import { describe, test } from "vitest";
import { catalogConfig, parseNextPage } from "../src/catalog.ts";
import { config } from "../src/config.ts";
import {
  BGM_RATING_ENDPOINT,
  BGM_RATING_USER_AGENT,
  CHROME_USER_AGENT,
  PLAY_KEYS,
  SEC_CH_UA,
  SITE_URL,
} from "../src/consts.ts";
import {
  aes128CbcEncryptPkcs7,
  base64Encode,
  md5Hex,
  utf8Encode,
} from "../src/crypto.ts";
import source from "../src/index.ts";
import { createTestHost } from "./dom.ts";
import {
  API_RESPONSE_JSON,
  CAPTCHA_PNG,
  CATALOG_FILTERED_HTML,
  CATALOG_PAGE2_HTML,
  DETAIL_HTML,
  HOME_HTML,
  MAC_MESSAGE_HTML,
  PLAY_DIRECT_HTML,
  PLAY_ENCRYPTED_HTML,
  PLAY_TRUNCATED_HTML,
  SEARCH_HTML,
  VERIFY_HTML,
  VXDEV_PLAY_HTML,
  yunPageHtml,
} from "./fixtures.ts";

type Route = MockResponse | ((request: MockRequest) => MockResponse);

function handler(routes: Record<string, Route>) {
  return (request: MockRequest): MockResponse => {
    const route =
      routes[`${request.method} ${request.url}`] ?? routes[request.url];
    if (!route) return { status: 404, text: "not found" };
    return typeof route === "function" ? route(request) : route;
  };
}

async function captureError(
  action: () => Promise<unknown>,
): Promise<SourceError> {
  try {
    await action();
  } catch (error) {
    assert.ok(
      error instanceof SourceError,
      `期望 SourceError，实际为 ${String(error)}`,
    );
    return error;
  }
  throw new Error("期望抛出错误，但调用成功");
}

describe("首页与渠道", () => {
  test("home 解析多个栏目并补全封面地址", async () => {
    const host = createTestHost({
      settings: { showBgmRating: "false", autoVerify: "false" },
      http: handler({ [`${SITE_URL}/`]: { text: HOME_HTML } }),
    });
    try {
      const result = await host.call<{ rows: MediaRow[] }>(source, "home");
      assert.equal(result.rows.length, 2);
      assert.equal(result.rows[0].title, "精选推荐");
      assert.equal(result.rows[0].items.length, 2);
      assert.equal(result.rows[0].items[0].id, "/detail/1773.html");
      assert.equal(result.rows[0].items[0].subtitle, "更新至252话");
      assert.equal(
        result.rows[0].items[0].cover?.url,
        "https://img.example/1773.jpg",
      );
      assert.equal(result.rows[0].layout, "wide");
      assert.ok(
        host.log.entries.some((entry) =>
          entry.message.startsWith("插件初始化完成"),
        ),
      );
      assert.ok(
        host.log.entries.some((entry) =>
          entry.message.startsWith("首页加载完成"),
        ),
      );
    } finally {
      host.restore();
    }
  });

  test("getChannel 使用首页前四个视频栏目", async () => {
    const host = createTestHost({
      settings: { showBgmRating: "false", autoVerify: "false" },
      http: handler({
        [`${SITE_URL}/`]: { text: HOME_HTML },
      }),
    });
    try {
      const first = await host.call<ChannelContent>(source, "getChannel", [
        "home-1",
      ]);
      assert.equal(first.items.length, 2);
      assert.equal(first.items[0].id, "/detail/1773.html");
      assert.equal(first.layout, "wide");

      const second = await host.call<ChannelContent>(source, "getChannel", [
        "home-2",
      ]);
      assert.equal(second.items[0].id, "/detail/8321.html");

      const missing = await host.call<ChannelContent>(source, "getChannel", [
        "home-3",
      ]);
      assert.equal(missing.items.length, 0);

      await assert.rejects(() => host.call(source, "getChannel", ["home-5"]));
      await assert.rejects(() => host.call(source, "getChannel", ["latest"]));
    } finally {
      host.restore();
    }
  });
});

describe("目录与搜索", () => {
  test("catalog 过滤整页结果后自动加载下一页", async () => {
    const host = createTestHost({
      settings: { showBgmRating: "false", autoVerify: "false" },
      http: handler({
        [`${SITE_URL}/vod/search/by/time/page/1.html`]: {
          text: CATALOG_FILTERED_HTML,
        },
        [`${SITE_URL}/vod/search/by/time/page/2.html`]: {
          text: CATALOG_PAGE2_HTML,
        },
      }),
    });
    try {
      const page = await host.call<{
        items: MediaRow["items"];
        next: string | null;
      }>(source, "catalog", [
        { by: ["time"], filterByName: ["动态漫", "AI漫剧"] },
      ]);
      assert.equal(page.items.length, 1);
      assert.equal(page.items[0].title, "吞噬星空");
      assert.equal(page.next, "3");
    } finally {
      host.restore();
    }
  });

  test("parseNextPage 读取激活项后面或候选链接中的页码", () => {
    assert.equal(
      parseNextPage(
        {
          next: [
            {
              text: "2",
              href: "/vod/search/by/time/page/2.html",
            },
          ],
          links: [],
        },
        1,
      ),
      2,
    );
    assert.equal(
      parseNextPage(
        {
          next: [],
          links: [
            { text: "2", href: "/vod/search/by/time/page/2.html" },
            { text: "3", href: "/vod/search/by/time/page/3.html" },
            { text: "尾页", href: "/vod/search/by/time/page/9.html" },
          ],
        },
        2,
      ),
      3,
    );
  });

  test("catalogConfig 提供排序和过滤选项", () => {
    const config = catalogConfig();
    assert.deepEqual(
      config.groups.map((group) => group.key),
      ["by", "filterByName"],
    );
    assert.equal(config.groups[0].required, true);
    assert.equal(
      config.groups[0].options.find((option) => option.selected)?.value,
      "time",
    );
    assert.equal(config.groups[1].multiple, true);
    assert.equal(config.groups[1].options.length, 2);
  });

  test("search 解析搜索结果", async () => {
    const url = `${SITE_URL}/vod/search.html?wd=${encodeURIComponent("吞噬星空")}`;
    const host = createTestHost({
      settings: { showBgmRating: "false", autoVerify: "false" },
      http: handler({ [url]: { text: SEARCH_HTML } }),
    });
    try {
      const result = await host.call<SearchResult>(source, "search", [
        "吞噬星空",
      ]);
      assert.equal(result.items.length, 2);
      assert.equal(result.items[0].title, "吞噬星空");
      assert.equal(result.hasMore, false);
      assert.equal(result.layout, "wide");
    } finally {
      host.restore();
    }
  });

  test("Bangumi 评分写入卡片角标", async () => {
    config.showBgmRating = true;
    const url = `${SITE_URL}/vod/search.html?wd=${encodeURIComponent("吞噬星空")}`;
    const host = createTestHost({
      settings: { showBgmRating: "true", autoVerify: "false" },
      http: handler({
        [url]: { text: SEARCH_HTML },
        [BGM_RATING_ENDPOINT]: {
          json: {
            results: [
              {
                inputId: "/detail/1773.html",
                status: "matched",
                rating: { score: 8.6 },
              },
            ],
          },
        },
      }),
    });
    try {
      const result = await host.call<SearchResult>(source, "search", [
        "吞噬星空",
      ]);
      assert.equal(result.items[0].subtitle, "更新至252话");
      assert.equal(result.items[0].badge, "★8.6");
      const bgmRequest = host.http.requests.find(
        (request) => request.url === BGM_RATING_ENDPOINT,
      );
      assert.equal(bgmRequest?.headers["User-Agent"], BGM_RATING_USER_AGENT);
      assert.equal(bgmRequest?.headers["Sec-Ch-Ua"], SEC_CH_UA);
    } finally {
      host.restore();
    }
  });

  test("评分接口报错时仍正常返回搜索数据", async () => {
    config.showBgmRating = true;
    const url = `${SITE_URL}/vod/search.html?wd=${encodeURIComponent("吞噬星空")}`;
    const host = createTestHost({
      settings: { showBgmRating: "true", autoVerify: "false" },
      http: handler({
        [url]: { text: SEARCH_HTML },
        [BGM_RATING_ENDPOINT]: { status: 500, text: "internal error" },
      }),
    });
    try {
      const result = await host.call<SearchResult>(source, "search", [
        "吞噬星空",
      ]);
      assert.equal(result.items.length, 2);
      assert.equal(result.items[0].subtitle, "更新至252话");
      assert.equal(result.items[0].badge, undefined);
      assert.ok(
        host.log.entries.some((entry) =>
          entry.message.includes("BGM 评分查询失败"),
        ),
      );
    } finally {
      host.restore();
    }
  });

  test("网络错误日志会去掉查询参数", async () => {
    const url = `${SITE_URL}/vod/search.html?wd=${encodeURIComponent("秘密")}`;
    const host = createTestHost({
      settings: { showBgmRating: "false", autoVerify: "false" },
      http: handler({ [url]: { status: 500, text: "boom" } }),
    });
    try {
      await assert.rejects(host.call(source, "search", ["秘密"]));
      const logText = host.log.entries.map((entry) => entry.message).join("\n");
      assert.ok(logText.includes("请求返回异常状态"));
      assert.equal(logText.includes("wd="), false);
      assert.equal(logText.includes("%E7%A7%98%E5%AF%86"), false);
    } finally {
      host.restore();
    }
  });
});

describe("详情与播放", () => {
  test("getDetail 解析详情、线路和剧集", async () => {
    const host = createTestHost({
      settings: { showBgmRating: "false", autoVerify: "false" },
      http: handler({
        [`${SITE_URL}/detail/8266.html`]: { text: DETAIL_HTML },
        [BGM_RATING_ENDPOINT]: { json: { results: [] } },
      }),
    });
    try {
      const detail = await host.call<MediaDetail>(source, "getDetail", [
        "/detail/8266.html",
      ]);
      assert.equal(detail.id, "/detail/8266.html");
      assert.equal(detail.title, "吞噬星空");
      assert.equal(detail.status, "更新至252话 | 2023-09-25 | 25分钟");
      assert.deepEqual(detail.tags, [
        "国产动漫",
        "科幻",
        "2023",
        "中国大陆",
        "奇幻",
      ]);
      assert.equal(
        detail.description,
        "声优：罗峰 / 洪 / 雷神\n剧情：地球少年罗峰的故事。",
      );
      assert.equal(
        detail.description?.includes("导演") ||
          detail.description?.includes("上映"),
        false,
      );
      assert.equal(detail.cover?.url, "https://img.example/cover-1773.jpg");
      assert.equal(detail.playSources?.length, 2);
      assert.equal(detail.playSources?.[0].name, "lmm");
      assert.equal(detail.playSources?.[0].episodes.length, 2);
      assert.equal(
        detail.playSources?.[0].episodes[0].id,
        "/play/8266_1_1.html",
      );
      assert.equal(
        detail.playSources?.[0].episodes[0].canonicalEpisodeId,
        "8266:1",
      );
      assert.equal(
        detail.playSources?.[0].episodes[0].extras?.playPath,
        "/play/8266_1_1.html",
      );
      assert.equal(
        detail.playSources?.[0].episodes[0].extras?.referer,
        `${SITE_URL}/detail/8266.html`,
      );
      assert.deepEqual(
        detail.rows?.map((row) => row.title),
        ["相关推荐", "推荐"],
      );
    } finally {
      host.restore();
    }
  });

  test("getDetail 过滤值为暂无的详情字段", async () => {
    const detailHtml = DETAIL_HTML.replace(
      "声优: 罗峰 / 洪 / 雷神",
      "声优: 暂无",
    )
      .replace("上映: 2023-09-25", "上映: 暂无")
      .replace("片长: 25分钟", "片长: 暂无");
    const host = createTestHost({
      settings: { showBgmRating: "false", autoVerify: "false" },
      http: handler({
        [`${SITE_URL}/detail/8266.html`]: { text: detailHtml },
        [BGM_RATING_ENDPOINT]: { json: { results: [] } },
      }),
    });
    try {
      const detail = await host.call<MediaDetail>(source, "getDetail", [
        "/detail/8266.html",
      ]);
      assert.equal(detail.status, "更新至252话");
      assert.equal(detail.description, "剧情：地球少年罗峰的故事。");
      assert.equal(detail.description?.includes("暂无"), false);
      assert.equal(detail.status?.includes("暂无"), false);
    } finally {
      host.restore();
    }
  });

  test("getDetail 使用全部别名查询 BGM 并用 nameCn 匹配弹幕", async () => {
    const detailHtml = DETAIL_HTML.replace(
      '<div class="video-subtitle">更新至252话</div>',
      '<div class="video-subtitle">吞噬星空 / Swallowed Star</div>',
    );
    const bgmBodies: Array<{
      items?: Array<{ inputId: string; names: string[] }>;
    }> = [];
    const host = createTestHost({
      settings: { showBgmRating: "true", autoVerify: "false" },
      http: handler({
        [`${SITE_URL}/detail/8266.html`]: { text: detailHtml },
        [BGM_RATING_ENDPOINT]: ({ body }: MockRequest) => {
          bgmBodies.push(JSON.parse(String(body)));
          return {
            json: {
              results: [
                {
                  inputId: "8266",
                  status: "matched",
                  subject: { nameCn: "吞噬星空（BGM）" },
                  rating: { score: 9.1 },
                },
              ],
            },
          };
        },
      }),
    });
    try {
      const detail = await host.call<MediaDetail>(source, "getDetail", [
        "/detail/8266.html",
      ]);
      const danmaku = detail.playSources?.[0].episodes[0].danmaku;
      assert.equal(danmaku?.type, "dandanplay");
      if (danmaku?.type !== "dandanplay") {
        throw new Error("缺少弹弹play 弹幕匹配信息");
      }
      assert.equal(danmaku.match?.title, "吞噬星空（BGM）");
      assert.equal(
        detail.status,
        "吞噬星空 / Swallowed Star | 2023-09-25 | 更新至252话 | 25分钟 | ★9.1",
      );

      const detailQuery = bgmBodies.find((body) =>
        body.items?.some((item) => item.inputId === "8266"),
      );
      assert.ok(detailQuery);
      assert.deepEqual(detailQuery.items?.[0].names, [
        "吞噬星空",
        "Swallowed Star",
      ]);
    } finally {
      host.restore();
    }
  });

  test("getDetail 为推荐列表补充 Bangumi 评分", async () => {
    const host = createTestHost({
      settings: { showBgmRating: "true", autoVerify: "false" },
      http: handler({
        [`${SITE_URL}/detail/8266.html`]: { text: DETAIL_HTML },
        [BGM_RATING_ENDPOINT]: {
          json: {
            results: [
              {
                inputId: "/detail/289.html",
                status: "matched",
                rating: { score: 9.4 },
              },
            ],
          },
        },
      }),
    });
    try {
      const detail = await host.call<MediaDetail>(source, "getDetail", [
        "/detail/8266.html",
      ]);
      const related = detail.rows?.find((row) => row.title === "相关推荐");
      const sidebar = detail.rows?.find((row) => row.title === "推荐");
      assert.equal(related?.items[0].badge, "★9.4");
      assert.equal(sidebar?.items[0].badge, undefined);
      assert.ok(
        host.http.requests.some(
          (request) => request.url === BGM_RATING_ENDPOINT,
        ),
      );
    } finally {
      host.restore();
    }
  });

  test("resolvePlay 直接返回 m3u8 地址", async () => {
    const host = createTestHost({
      settings: { showBgmRating: "false", autoVerify: "false" },
      http: handler({
        [`${SITE_URL}/play/8266_1_1.html`]: { text: PLAY_DIRECT_HTML },
      }),
    });
    try {
      const playback = await host.call<PlaybackDescriptor>(
        source,
        "resolvePlay",
        [
          {
            id: "/play/8266_1_1.html",
            title: "第1集",
            extras: {
              playPath: "/play/8266_1_1.html",
              referer: `${SITE_URL}/detail/8266.html`,
            },
          },
        ],
      );
      assert.equal(playback.url, "https://media.example/vod/index.m3u8");
      assert.equal(playback.kind, "hls");
      assert.equal(playback.headers?.Referer, `${SITE_URL}/play/8266_1_1.html`);
      assert.equal(playback.headers?.["User-Agent"], CHROME_USER_AGENT);
    } finally {
      host.restore();
    }
  });

  test("resolvePlay 解码 encrypt=2 的 Base64 地址", async () => {
    const host = createTestHost({
      settings: { showBgmRating: "false", autoVerify: "false" },
      http: handler({
        [`${SITE_URL}/play/8266_1_2.html`]: { text: PLAY_ENCRYPTED_HTML },
      }),
    });
    try {
      const playback = await host.call<PlaybackDescriptor>(
        source,
        "resolvePlay",
        [
          {
            id: "/play/8266_1_2.html",
            title: "第2集",
            extras: { playPath: "/play/8266_1_2.html" },
          },
        ],
      );
      assert.equal(playback.url, "https://media.example/encrypted/index.m3u8");
      assert.equal(playback.kind, "hls");
    } finally {
      host.restore();
    }
  });

  test("resolvePlay 截断带参数的 m3u8 地址", async () => {
    const host = createTestHost({
      settings: { showBgmRating: "false", autoVerify: "false" },
      http: handler({
        [`${SITE_URL}/play/8266_1_4.html`]: { text: PLAY_TRUNCATED_HTML },
      }),
    });
    try {
      const playback = await host.call<PlaybackDescriptor>(
        source,
        "resolvePlay",
        [
          {
            id: "/play/8266_1_4.html",
            title: "第4集",
            extras: { playPath: "/play/8266_1_4.html" },
          },
        ],
      );
      assert.equal(playback.url, "https://media.example/vod/index.m3u8");
      assert.equal(playback.kind, "hls");
    } finally {
      host.restore();
    }
  });

  test("云解析失败时退回原始播放地址", async () => {
    const playPageUrl = `${SITE_URL}/play/8266_3_2.html`;
    const host = createTestHost({
      settings: { showBgmRating: "false", autoVerify: "false" },
      http: handler({
        [playPageUrl]: { text: VXDEV_PLAY_HTML },
        [`https://yun.92cj.com/yunbox/?type=vxdev&vid=vx-token-video-id&referer=${playPageUrl}`]:
          { status: 500, text: "" },
      }),
    });
    try {
      const playback = await host.call<PlaybackDescriptor>(
        source,
        "resolvePlay",
        [
          {
            id: "/play/8266_3_2.html",
            title: "第3集",
            extras: { playPath: "/play/8266_3_2.html" },
          },
        ],
      );
      assert.equal(playback.kind, "other");
      assert.equal(playback.headers?.Referer, playPageUrl);
      assert.equal(playback.headers?.["User-Agent"], CHROME_USER_AGENT);
      assert.ok(host.log.entries.some((entry) => entry.level === "warn"));
    } finally {
      host.restore();
    }
  });

  test("resolvePlay 走云解析接口并解密 token", async () => {
    const referer = `${SITE_URL}/detail/8266.html`;
    const playPageUrl = `${SITE_URL}/play/8266_3_1.html`;
    const token = "secret-token";
    let encryptedToken = "";
    const yunUrl = `https://yun.92cj.com/yunbox/?type=vxdev&vid=vx-token-video-id&referer=${playPageUrl}`;
    const apiUrl = "https://yun.92cj.com/player/api.php";

    const host = createTestHost({
      settings: { showBgmRating: "false", autoVerify: "false" },
      http: handler({
        [playPageUrl]: { text: VXDEV_PLAY_HTML },
        [yunUrl]: () => ({ text: yunPageHtml(encryptedToken) }),
        [`POST ${apiUrl}`]: { text: API_RESPONSE_JSON },
      }),
    });
    try {
      encryptedToken = base64Encode(
        await aes128CbcEncryptPkcs7(
          utf8Encode(token),
          PLAY_KEYS[0][0],
          PLAY_KEYS[0][1],
        ),
      );
      const playback = await host.call<PlaybackDescriptor>(
        source,
        "resolvePlay",
        [
          {
            id: "/play/8266_3_1.html",
            title: "第3集",
            extras: { playPath: "/play/8266_3_1.html", referer },
          },
        ],
      );
      assert.equal(playback.url, "https://media.example/final/index.m3u8");
      assert.equal(playback.kind, "hls");
      assert.deepEqual(playback.headers, {
        "User-Agent": CHROME_USER_AGENT,
      });

      const apiRequest = host.http.requests.find(
        (request) => request.url === apiUrl,
      );
      assert.ok(apiRequest);
      assert.match(String(apiRequest.body), /token=secret-token/);
      assert.equal(apiRequest.headers.Referer, yunUrl);
    } finally {
      host.restore();
    }
  });
});

describe("身份验证", () => {
  const searchUrl = `${SITE_URL}/vod/search.html?wd=${encodeURIComponent("吞噬星空")}`;
  const captchaUrl = `${SITE_URL}/index.php/verify/index.html?`;

  test("搜索被拦截时抛出带 pageId/args 的 AUTH_REQUIRED", async () => {
    const host = createTestHost({
      settings: { autoVerify: "false" },
      http: handler({
        [searchUrl]: { text: VERIFY_HTML },
        [captchaUrl]: {
          body: new Uint8Array(CAPTCHA_PNG),
          headers: { "Content-Type": "image/png" },
        },
      }),
    });
    try {
      const error = await captureError(() =>
        host.call(source, "search", ["吞噬星空"]),
      );
      assert.equal(error.code, "AUTH_REQUIRED");
      assert.equal(error.pageId, "verify");
      const challengeId = error.args?.challengeId ?? "";
      assert.ok(challengeId.length > 0);

      const page = await host.call<PageSpec>(source, "getPage", [
        "verify",
        { challengeId },
      ]);
      assert.equal(page.type, "captcha");
      assert.equal(page.id, "verify");
      assert.equal(page.fields?.[0].key, "code");
      assert.match(page.imageUrl ?? "", /^data:image\/png;base64,/);
      assert.equal(page.state?.challengeId, challengeId);
    } finally {
      host.restore();
    }
  });

  test("验证码页面通过 state 绑定挑战，可刷新和提交", async () => {
    const host = createTestHost({
      settings: { autoVerify: "false" },
      http: handler({
        [captchaUrl]: {
          body: new Uint8Array(CAPTCHA_PNG),
          headers: { "Content-Type": "image/png" },
        },
        [`POST ${SITE_URL}/index.php/ajax/verify_check?type=search&verify=1234`]:
          { json: { code: 1 } },
        [`POST ${SITE_URL}/index.php/ajax/verify_check?type=search&verify=0000`]:
          { json: { code: 0 } },
      }),
    });
    try {
      const page = await host.call<PageSpec>(source, "getPage", ["verify", {}]);
      assert.equal(page.type, "captcha");
      const firstId = page.state?.challengeId ?? "";
      assert.ok(firstId.length > 0);

      const refreshed = await host.call<{ type: string; page: PageSpec }>(
        source,
        "onPageEvent",
        [
          "verify",
          {
            actionId: "refresh",
            values: {},
            state: { challengeId: firstId },
          },
        ],
      );
      assert.equal(refreshed.type, "update");
      const secondId = refreshed.page.state?.challengeId ?? "";
      assert.ok(secondId.length > 0);
      assert.notEqual(secondId, firstId);

      const empty = await host.call<{ type: string; page: PageSpec }>(
        source,
        "onPageEvent",
        [
          "verify",
          {
            actionId: "submit",
            values: { code: "  " },
            state: { challengeId: secondId },
          },
        ],
      );
      assert.equal(empty.type, "update");
      assert.equal(empty.page.status, "请输入验证码");
      assert.equal(empty.page.state?.challengeId, secondId);

      const passed = await host.call<{ type: string }>(source, "onPageEvent", [
        "verify",
        {
          actionId: "submit",
          values: { code: "1234" },
          state: { challengeId: secondId },
        },
      ]);
      assert.deepEqual(passed, { type: "close" });

      const nextPage = await host.call<PageSpec>(source, "getPage", [
        "verify",
        {},
      ]);
      const thirdId = nextPage.state?.challengeId ?? "";
      const failed = await host.call<{ type: string; page: PageSpec }>(
        source,
        "onPageEvent",
        [
          "verify",
          {
            actionId: "submit",
            values: { code: "0000" },
            state: { challengeId: thirdId },
          },
        ],
      );
      assert.equal(failed.type, "update");
      assert.equal(failed.page.status, "验证码错误或已过期，请重新输入");
      assert.notEqual(failed.page.state?.challengeId, thirdId);
    } finally {
      host.restore();
    }
  });

  test("提交时缺少或过期的挑战不会直接调用校验接口", async () => {
    const host = createTestHost({
      settings: { autoVerify: "false" },
      http: handler({
        [captchaUrl]: {
          body: new Uint8Array(CAPTCHA_PNG),
          headers: { "Content-Type": "image/png" },
        },
      }),
    });
    try {
      const result = await host.call<{ type: string; page: PageSpec }>(
        source,
        "onPageEvent",
        [
          "verify",
          {
            actionId: "submit",
            values: { code: "1234" },
            state: { challengeId: "expired-challenge" },
          },
        ],
      );
      assert.equal(result.type, "update");
      assert.equal(result.page.status, "验证码已过期，请重新输入");
      assert.equal(
        host.http.requests.some((request) =>
          request.url.includes("verify_check"),
        ),
        false,
      );
    } finally {
      host.restore();
    }
  });

  test("自动验证成功后会重新请求原页面", async () => {
    let searchCount = 0;
    let smartFields: URLSearchParams | undefined;
    const host = createTestHost({
      settings: { autoVerify: "true" },
      http: handler({
        [searchUrl]: () => {
          searchCount += 1;
          return { text: searchCount === 1 ? VERIFY_HTML : SEARCH_HTML };
        },
        [`POST ${SITE_URL}/index.php/ajax/smart_verify`]: ({
          body,
        }: MockRequest) => {
          smartFields = new URLSearchParams(String(body));
          return { json: { code: 1 } };
        },
      }),
    });
    try {
      const result = await host.call<SearchResult>(source, "search", [
        "吞噬星空",
      ]);
      assert.equal(searchCount, 2);
      assert.equal(result.items.length, 2);
      const timestamp = smartFields?.get("ts") ?? "";
      assert.match(timestamp, /^\d+$/);
      assert.equal(
        smartFields?.get("smart_token"),
        await md5Hex(`${timestamp}Lmm2026@VipS3cr3t!Kx9PqZ`),
      );
    } finally {
      host.restore();
    }
  });

  test("站点维护提示转为 NETWORK 错误", async () => {
    const host = createTestHost({
      settings: { autoVerify: "false" },
      http: handler({ [searchUrl]: { text: MAC_MESSAGE_HTML } }),
    });
    try {
      const error = await captureError(() =>
        host.call(source, "search", ["吞噬星空"]),
      );
      assert.equal(error.code, "NETWORK");
      assert.match(error.message, /站点维护中/);
      assert.match(error.message, /请稍后再访问/);
    } finally {
      host.restore();
    }
  });

  test("未知页面返回 NOT_FOUND", async () => {
    const host = createTestHost({ settings: { autoVerify: "false" } });
    try {
      const error = await captureError(() =>
        host.call(source, "getPage", ["missing"]),
      );
      assert.equal(error.code, "NOT_FOUND");
    } finally {
      host.restore();
    }
  });
});
