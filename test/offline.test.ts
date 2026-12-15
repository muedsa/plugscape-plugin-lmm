import { describe, expect, test } from "vitest";
import { queryBgmMatches, queryRatings } from "../src/bgm.ts";
import { createCaptchaChallenge, getCaptchaChallenge } from "../src/captcha.ts";
import { createTestHost } from "./dom.ts";

const PNG = Uint8Array.of(
  0x89,
  0x50,
  0x4e,
  0x47,
  0x0d,
  0x0a,
  0x1a,
  0x0a,
  0,
  0,
  0,
  0,
);

describe("验证码 data URL", () => {
  test("PNG 图片编码为标准带填充 Base64", async () => {
    const host = createTestHost({
      http: (request) => {
        const url = new URL(request.url);
        if (
          url.host === "www.lmm21.com" &&
          url.pathname === "/index.php/verify/index.html"
        ) {
          return {
            status: 200,
            headers: { "content-type": "image/png" },
            body: PNG,
          };
        }
        return { status: 404, body: "not found" };
      },
    });
    try {
      const challenge = await createCaptchaChallenge();
      expect(challenge.mime).toBe("image/png");
      expect(challenge.imageUrl).toBe(
        `data:image/png;base64,${Buffer.from(PNG).toString("base64")}`,
      );
      expect(getCaptchaChallenge(challenge.id)).toEqual(challenge);
    } finally {
      host.restore();
    }
  });

  test("非图片内容不登记挑战", async () => {
    const host = createTestHost({
      http: () => ({
        status: 200,
        headers: { "content-type": "text/html" },
        body: "<html>not image</html>",
      }),
    });
    try {
      await expect(createCaptchaChallenge()).rejects.toMatchObject({
        code: "NETWORK",
      });
    } finally {
      host.restore();
    }
  });
});

describe("BGM 评分响应", () => {
  function hostWith(body: string) {
    return createTestHost({
      http: () => ({
        status: 200,
        headers: { "content-type": "application/json" },
        body,
      }),
    });
  }

  test("按 results 读取评分与规范名", async () => {
    const host = hostWith(
      JSON.stringify({
        results: [
          {
            inputId: "1",
            status: "matched",
            subject: { name: "原名", nameCn: "中文名" },
            rating: { score: 8.6 },
          },
        ],
      }),
    );
    try {
      const matches = await queryBgmMatches([{ id: "1", title: "测试" }], {
        respectSetting: false,
      });
      expect(matches.get("1")).toEqual({
        score: 8.6,
        nameCn: "中文名",
        name: "原名",
      });
    } finally {
      host.restore();
    }
  });

  test("非 JSON 响应不抛出，返回空结果", async () => {
    const host = hostWith("not json");
    try {
      const matches = await queryBgmMatches([{ id: "1", title: "测试" }], {
        respectSetting: false,
      });
      expect(matches.size).toBe(0);
      // 列表评分路径同样只得到空结果，不影响卡片数据。
      expect(await queryRatings([{ id: "1", title: "测试" }])).toEqual(
        new Map(),
      );
      // 带别名的查询也回退为空结果。
      const aliases = await queryBgmMatches(
        [{ id: "2", title: "测试", aliases: ["别名"] }],
        { respectSetting: false },
      );
      expect(aliases.size).toBe(0);
    } finally {
      host.restore();
    }
  });
});
