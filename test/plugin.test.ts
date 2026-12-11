import assert from "node:assert/strict";
import type {
  CatalogPage,
  ChannelContent,
  MediaDetail,
  MediaRow,
  MediaSummary,
  PlaybackDescriptor,
  SearchResult,
} from "@plugscape/sdk";
import { SourceError } from "@plugscape/sdk";
import type { MockHost } from "@plugscape/testing";
import { describe, test } from "vitest";
import { catalogConfig } from "../src/catalog.ts";
import { BGM_RATING_ENDPOINT, BGM_RATING_USER_AGENT } from "../src/consts.ts";
import { postJson } from "../src/http.ts";
import source from "../src/index.ts";
import { createLiveHost } from "./live-host.ts";

/** 线上请求可能有多个页面和 BGM 查询，给单测留出足够时间。 */
const LIVE_TEST_TIMEOUT = 60_000;

function assertMedia(item: MediaSummary): void {
  assert.equal(typeof item.id, "string");
  assert.ok(item.id.length > 0);
  assert.equal(typeof item.title, "string");
  assert.ok(item.title.length > 0);
  if (item.subtitle !== undefined) {
    assert.equal(typeof item.subtitle, "string");
  }
}

function assertRows(rows: MediaRow[]): void {
  assert.ok(Array.isArray(rows));
  assert.ok(rows.length > 0);
  for (const row of rows) {
    assert.equal(typeof row.id, "string");
    assert.equal(typeof row.title, "string");
    assert.ok(row.title.length > 0);
    assert.ok(Array.isArray(row.items));
    assert.ok(row.items.length > 0);
    for (const item of row.items) {
      assertMedia(item);
    }
  }
}

async function loadHome(host: MockHost): Promise<MediaRow[]> {
  const result = await host.call<{ rows: MediaRow[] }>(source, "home");
  assertRows(result.rows);
  return result.rows;
}

describe("线上首页与渠道", () => {
  test(
    "首页和渠道返回当前站点的真实栏目结构",
    async () => {
      const host = createLiveHost({
        settings: { showBgmRating: "false", autoVerify: "false" },
      });
      try {
        await loadHome(host);

        const channel = await host.call<ChannelContent>(source, "getChannel", [
          "home-1",
        ]);
        assert.ok(Array.isArray(channel.items));
        assert.ok(channel.items.length > 0);
        for (const item of channel.items) {
          assertMedia(item);
        }

        await assert.rejects(
          () => host.call(source, "getChannel", ["home-5"]),
          (error: unknown) =>
            error instanceof SourceError && error.code === "NOT_FOUND",
        );
      } finally {
        host.restore();
      }
    },
    LIVE_TEST_TIMEOUT,
  );
});

describe("线上搜索", () => {
  test(
    "使用首页真实标题搜索并返回媒体列表",
    async () => {
      const host = createLiveHost({
        settings: { showBgmRating: "false", autoVerify: "true" },
      });
      try {
        const rows = await loadHome(host);
        const keyword = rows[0].items[0].title;
        const result = await host.call<SearchResult>(source, "search", [
          keyword,
        ]);
        assert.ok(Array.isArray(result.items));
        assert.ok(result.items.length > 0);
        assert.equal(typeof result.hasMore, "boolean");
        for (const item of result.items) {
          assertMedia(item);
        }
      } finally {
        host.restore();
      }
    },
    LIVE_TEST_TIMEOUT,
  );
});

describe("线上目录", () => {
  test(
    "目录使用真实服务返回卡片和分页信息",
    async () => {
      const config = catalogConfig();
      assert.deepEqual(
        config.groups.map((group) => group.key),
        ["by", "filterByName"],
      );

      const host = createLiveHost({
        settings: { showBgmRating: "false", autoVerify: "true" },
      });
      try {
        const page = await host.call<CatalogPage>(source, "catalog", [
          { by: ["time"], filterByName: [] },
        ]);
        assert.ok(Array.isArray(page.items));
        assert.ok(page.items.length > 0);
        for (const item of page.items) {
          assertMedia(item);
        }
        assert.equal(page.next === null || typeof page.next === "string", true);
      } finally {
        host.restore();
      }
    },
    LIVE_TEST_TIMEOUT,
  );
});

describe("线上详情与取流", () => {
  test(
    "从真实首页进入详情，校验 BGM 匹配并解析播放地址",
    async () => {
      const host = createLiveHost({
        settings: { showBgmRating: "true", autoVerify: "false" },
      });
      try {
        const rows = await loadHome(host);
        const target = rows[0].items[0];
        const detail = await host.call<MediaDetail>(source, "getDetail", [
          target.id,
        ]);

        assert.equal(detail.id, target.id);
        assert.ok(detail.title.length > 0);
        if (detail.description !== undefined) {
          assert.equal(typeof detail.description, "string");
        }
        if (detail.tags !== undefined) {
          assert.ok(Array.isArray(detail.tags));
        }
        assert.ok(Array.isArray(detail.playSources));
        assert.ok(detail.playSources.length > 0);
        const firstSource = detail.playSources[0];
        assert.ok(firstSource.episodes.length > 0);
        const episode = firstSource.episodes[0];
        assert.equal(episode.danmaku?.type, "dandanplay");
        if (episode.danmaku?.type === "dandanplay") {
          const match = episode.danmaku.match;
          assert.equal(typeof match?.title, "string");
          assert.ok((match?.title ?? "").length > 0);
          const aliases = match?.aliases;
          if (aliases !== undefined) {
            assert.ok(Array.isArray(aliases));
            assert.ok(aliases.length > 0);
            for (const alias of aliases) {
              assert.equal(typeof alias, "string");
              assert.ok(alias.length > 0);
            }
            // 别名只用于主标题匹配失败后的回退，不应重复主标题。
            assert.ok(!aliases.includes(match?.title ?? ""));
          }
        }
        assert.ok(
          host.http.requests.some(
            (request) => request.url === BGM_RATING_ENDPOINT,
          ),
        );

        const playback = await host.call<PlaybackDescriptor>(
          source,
          "resolvePlay",
          [episode],
        );
        assert.match(playback.url, /^https?:\/\//);
      } finally {
        host.restore();
      }
    },
    LIVE_TEST_TIMEOUT,
  );
});

describe("线上 BGM 接口", () => {
  test(
    "批量评分接口仍返回 results 结构",
    async () => {
      const host = createLiveHost({
        settings: { showBgmRating: "false", autoVerify: "false" },
      });
      try {
        const rows = await loadHome(host);
        const title = rows[0].items[0].title;
        const body = await postJson(
          BGM_RATING_ENDPOINT,
          { items: [{ inputId: "live-test", names: [title] }] },
          {
            headers: { "User-Agent": BGM_RATING_USER_AGENT },
            timeoutMs: 20_000,
          },
        );
        const parsed = JSON.parse(body) as {
          results?: unknown;
        };
        assert.ok(Array.isArray(parsed.results));
        for (const result of parsed.results) {
          const item = result as Record<string, unknown>;
          assert.equal(typeof item.inputId, "string");
          if (item.status === "matched") {
            assert.equal(
              typeof item.subject === "object" && item.subject !== null,
              true,
            );
          }
        }
      } finally {
        host.restore();
      }
    },
    LIVE_TEST_TIMEOUT,
  );
});
