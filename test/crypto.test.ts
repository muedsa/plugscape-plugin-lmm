import assert from "node:assert/strict";
import { createCipheriv, createHash, randomBytes } from "node:crypto";
import { createMockHost } from "@plugscape/testing";
import { afterAll, beforeAll, describe, test } from "vitest";
import {
  aes128CbcDecryptPkcs7,
  aes128CbcEncryptPkcs7,
  base64Decode,
  base64Encode,
  hexToBytes,
  md5Hex,
  normalizeBase64Input,
  utf8Decode,
  utf8Encode,
} from "../src/crypto.ts";

let host: ReturnType<typeof createMockHost>;

beforeAll(() => {
  // 原生 crypto 通过宿主桥接调用，测试前安装模拟宿主。
  host = createMockHost();
});

afterAll(() => {
  host.restore();
});

describe("UTF-8 与 Base64", () => {
  test("中文和 emoji 往返一致", () => {
    for (const text of [
      "路漫漫",
      "在线动漫 🎬",
      "",
      "ASCII only",
      "混合 mixed 文本",
    ]) {
      assert.equal(utf8Decode(utf8Encode(text)), text);
      assert.equal(Buffer.from(utf8Encode(text)).toString("utf8"), text);
    }
  });

  test("Base64 与 Buffer 一致", async () => {
    for (const length of [0, 1, 2, 3, 4, 5, 16, 17, 255]) {
      const bytes = new Uint8Array(randomBytes(length));
      const encoded = await base64Encode(bytes);
      assert.equal(encoded, Buffer.from(bytes).toString("base64"));
      assert.deepEqual(
        Array.from(await base64Decode(encoded)),
        Array.from(bytes),
      );
      // 标准带填充输入也能解码。
      assert.deepEqual(
        Array.from(await base64Decode(Buffer.from(bytes).toString("base64"))),
        Array.from(bytes),
      );
    }
    assert.equal(await base64Encode(new Uint8Array(0)), "");
  });

  test("忽略 Base64 空白字符", async () => {
    assert.deepEqual(
      Array.from(await base64Decode("aGVs bG8=\n")),
      Array.from(Buffer.from("hello")),
    );
    assert.deepEqual(
      Array.from(await base64Decode("\taGVs\r\nbG8 ")),
      Array.from(Buffer.from("hello")),
    );
  });

  test("兼容 URL-safe 字母表和缺省填充", async () => {
    assert.deepEqual(
      Array.from(await base64Decode("aGVsbG8")),
      Array.from(Buffer.from("hello")),
    );
    assert.deepEqual(Array.from(await base64Decode("-_8")), [0xfb, 0xff]);
    assert.deepEqual(
      Array.from(await base64Decode("aGVsbG8=")),
      Array.from(Buffer.from("hello")),
    );
  });

  test("输入归一化规则同时服务 codec 与 transform", () => {
    assert.equal(normalizeBase64Input(" aGVs\nbG8 "), "aGVsbG8=");
    assert.equal(normalizeBase64Input("-_8"), "+/8=");
    assert.equal(normalizeBase64Input("aGVsbG8="), "aGVsbG8=");
  });

  test("拒绝非法 Base64 输入", async () => {
    // 表外字符。
    await assert.rejects(() => base64Decode("!!!!"));
    // 非零尾部填充位。
    await assert.rejects(() => base64Decode("ab=="));
    // 填充出现在数据中间。
    await assert.rejects(() => base64Decode("aGVsbG8=a"));
  });
});

describe("MD5", () => {
  test("标准测试向量", async () => {
    assert.equal(await md5Hex(""), "d41d8cd98f00b204e9800998ecf8427e");
    assert.equal(await md5Hex("abc"), "900150983cd24fb0d6963f7d28e17f72");
    assert.equal(
      await md5Hex("The quick brown fox jumps over the lazy dog"),
      "9e107d9d372bb6826bd81d3542a419d6",
    );
  });

  test("与 node:crypto 一致", async () => {
    for (const text of [
      "路漫漫",
      "1735660800Lmm2026@VipS3cr3t!Kx9PqZ",
      "x".repeat(1000),
    ]) {
      assert.equal(
        await md5Hex(text),
        createHash("md5").update(text, "utf8").digest("hex"),
      );
    }
  });
});

describe("AES-128", () => {
  test("CBC + PKCS7 与 node:crypto 互通", async () => {
    for (const length of [0, 1, 15, 16, 17, 64, 1000]) {
      const key = randomBytes(16);
      const iv = randomBytes(16);
      const plaintext = new Uint8Array(randomBytes(length));

      const nodeCipher = createCipheriv("aes-128-cbc", key, iv);
      const expected = Buffer.concat([
        nodeCipher.update(Buffer.from(plaintext)),
        nodeCipher.final(),
      ]);

      const actual = await aes128CbcEncryptPkcs7(
        plaintext,
        new Uint8Array(key),
        new Uint8Array(iv),
      );
      assert.deepEqual(Array.from(actual), Array.from(expected));

      const decrypted = await aes128CbcDecryptPkcs7(
        actual,
        new Uint8Array(key),
        new Uint8Array(iv),
      );
      assert.deepEqual(Array.from(decrypted), Array.from(plaintext));
    }
  });

  test("可以解密 node:crypto 生成的站点 token", async () => {
    const key = "&_MP&GzFSu8M_jkp";
    const iv = "4wcyIgh+#gKDv(RC";
    const token = "9f2a1c7d4e6b8a0c";
    const cipher = createCipheriv(
      "aes-128-cbc",
      Buffer.from(key, "utf8"),
      Buffer.from(iv, "utf8"),
    );
    const encrypted = Buffer.concat([
      cipher.update(token, "utf8"),
      cipher.final(),
    ]);
    const decrypted = await aes128CbcDecryptPkcs7(
      new Uint8Array(encrypted),
      key,
      iv,
    );
    assert.equal(utf8Decode(decrypted), token);
  });

  test("拒绝无效的 PKCS7 填充", async () => {
    const key = randomBytes(16);
    const iv = randomBytes(16);
    // 全零密文的末字节为 0，PKCS7 填充长度必然无效。
    const ciphertext = new Uint8Array(16);
    await assert.rejects(() =>
      aes128CbcDecryptPkcs7(
        ciphertext,
        new Uint8Array(key),
        new Uint8Array(iv),
      ),
    );
  });

  test("拒绝非 16 字节密钥和 IV", async () => {
    await assert.rejects(() =>
      aes128CbcEncryptPkcs7(
        new Uint8Array(3),
        new Uint8Array(15),
        new Uint8Array(16),
      ),
    );
    await assert.rejects(() =>
      aes128CbcDecryptPkcs7(
        hexToBytes("69c4e0d86a7b0430d8cdb78070b4c55a"),
        "short-key",
        "short-iv",
      ),
    );
  });
});

describe("hex", () => {
  test("与 Buffer 互转", () => {
    const bytes = new Uint8Array([0, 1, 15, 16, 255]);
    assert.equal(Buffer.from(bytes).toString("hex"), "00010f10ff");
    assert.deepEqual(Array.from(hexToBytes("00010f10ff")), Array.from(bytes));
  });

  test("拒绝非法十六进制文本", () => {
    assert.throws(() => hexToBytes("0g"));
    assert.throws(() => hexToBytes("abc"));
  });
});
