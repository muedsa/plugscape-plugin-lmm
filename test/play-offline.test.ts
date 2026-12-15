import { createCipheriv, randomBytes } from "node:crypto";
import type { Episode } from "@plugscape/sdk";
import type { MockRequest, MockResponse } from "@plugscape/testing";
import { describe, expect, test } from "vitest";
import { PLAY_KEYS, YUN_SITE } from "../src/consts.ts";
import { resolvePlay } from "../src/play.ts";
import { createTestHost } from "./dom.ts";

const PLAY_PATH = "/play/8266_1_1.html";

function playerScript(player: Record<string, unknown>): string {
  return `<html><head><title>路漫漫</title></head><body><script>var player_aaaa = ${JSON.stringify(
    player,
  )}</script></body></html>`;
}

function yunScript(token: string): string {
  return `<html><body><script>
var vid = "vid-1";
var t = "1700000000";
var token = "${token}";
var act = "play";
var play = "0";
$.post("/api/play", {"vid": vid, "t": t, "token": getc(token), "act": act, "play": play});
</script></body></html>`;
}

function encryptToken(token: string, key: string, iv: string): string {
  const cipher = createCipheriv(
    "aes-128-cbc",
    Buffer.from(key, "utf8"),
    Buffer.from(iv, "utf8"),
  );
  return Buffer.concat([cipher.update(token, "utf8"), cipher.final()]).toString(
    "base64",
  );
}

function episodeOf(path = PLAY_PATH): Episode {
  return {
    id: path,
    title: "测试剧集",
    extras: { playPath: path },
  };
}

interface Routes {
  playHtml: string;
  yunHtml?: string;
  apiBody?: string;
}

function hostWith(routes: Routes, onDecodeBase64?: () => void) {
  const handler = (request: MockRequest): MockResponse => {
    const url = new URL(request.url);
    if (url.host === "www.lmm21.com" && url.pathname === PLAY_PATH) {
      return {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8" },
        body: routes.playHtml,
      };
    }
    if (url.host === YUN_SITE && url.pathname === "/yunbox/") {
      return {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8" },
        body: routes.yunHtml ?? "",
      };
    }
    if (url.host === YUN_SITE && url.pathname === "/api/play") {
      return {
        status: 200,
        headers: { "content-type": "application/json" },
        body: routes.apiBody ?? "{}",
      };
    }
    return { status: 404, body: "not found" };
  };
  return createTestHost({
    http: handler,
    native: {
      ...(onDecodeBase64
        ? {
            "codec.decodeBase64": (args: readonly unknown[]) => {
              onDecodeBase64();
              return new Uint8Array(Buffer.from(String(args[0]), "base64"));
            },
          }
        : {}),
    },
  });
}

describe("播放地址离线解析", () => {
  test("直连 mp4 不再依赖云解析", async () => {
    const url = "https://cdn.example.com/direct.mp4";
    const host = hostWith({
      playHtml: playerScript({
        url: Buffer.from(url, "utf8").toString("base64"),
        encrypt: 2,
      }),
    });
    try {
      const descriptor = await resolvePlay(episodeOf());
      expect(descriptor.url).toBe(url);
      expect(descriptor.kind).toBe("mp4");
    } finally {
      host.restore();
    }
  });

  test("损坏的 url_next 不影响本集地址", async () => {
    const url = "https://cdn.example.com/direct.mp4";
    const host = hostWith({
      playHtml: playerScript({
        url: Buffer.from(url, "utf8").toString("base64"),
        url_next: "这不是 Base64***",
        encrypt: 2,
      }),
    });
    try {
      const descriptor = await resolvePlay(episodeOf());
      expect(descriptor.url).toBe(url);
      expect(descriptor.kind).toBe("mp4");
    } finally {
      host.restore();
    }
  });

  test("第一组密钥失败后改用第二组，token 只解一次 Base64", async () => {
    let decodes = 0;
    const token = encryptToken("token-value", ...PLAY_KEYS[1]);
    const host = hostWith(
      {
        playHtml: playerScript({
          url: "https://cdn.example.com/video-id",
          encrypt: 0,
          from: "vxdev",
        }),
        yunHtml: yunScript(token),
        apiBody: JSON.stringify({
          code: 200,
          url: "https://cdn.example.com/out.m3u8",
        }),
      },
      () => {
        decodes += 1;
      },
    );
    try {
      const descriptor = await resolvePlay(episodeOf());
      expect(descriptor.url).toBe("https://cdn.example.com/out.m3u8");
      expect(descriptor.kind).toBe("hls");
      expect(decodes).toBe(1);
    } finally {
      host.restore();
    }
  });

  test("所有密钥都失败时回退原始地址", async () => {
    // 15 字节密文不是 AES 整块，解密会确定性地失败，两组密钥都解不开。
    const token = Buffer.from(randomBytes(15)).toString("base64");
    const host = hostWith({
      playHtml: playerScript({
        url: "https://cdn.example.com/video-id",
        encrypt: 0,
        from: "vxdev",
      }),
      yunHtml: yunScript(token),
      apiBody: "{}",
    });
    try {
      const descriptor = await resolvePlay(episodeOf());
      expect(descriptor.url).toBe("https://cdn.example.com/video-id");
      expect(descriptor.kind).toBe("other");
    } finally {
      host.restore();
    }
  });
});
