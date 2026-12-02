import assert from "node:assert/strict";
import { createCipheriv, createHash, randomBytes } from "node:crypto";
import { describe, test } from "vitest";
import {
  aes128CbcDecryptPkcs7,
  aes128CbcEncryptPkcs7,
  base64Decode,
  base64Encode,
  hexToBytes,
  md5Hex,
  utf8Decode,
  utf8Encode,
} from "../src/crypto.ts";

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

  test("Base64 与 Buffer 一致", () => {
    for (const length of [0, 1, 2, 3, 4, 5, 16, 17, 255]) {
      const bytes = new Uint8Array(randomBytes(length));
      const encoded = base64Encode(bytes);
      assert.equal(encoded, Buffer.from(bytes).toString("base64"));
      assert.deepEqual(Array.from(base64Decode(encoded)), Array.from(bytes));
    }
  });

  test("忽略 Base64 空白字符", () => {
    assert.deepEqual(
      Array.from(base64Decode("aGVs bG8=\n")),
      Array.from(Buffer.from("hello")),
    );
  });

  test("兼容 URL-safe 字母表和缺省填充", () => {
    assert.deepEqual(
      Array.from(base64Decode("aGVsbG8")),
      Array.from(Buffer.from("hello")),
    );
    assert.deepEqual(Array.from(base64Decode("-_8")), [0xfb, 0xff]);
  });
});

describe("MD5", () => {
  test("标准测试向量", () => {
    assert.equal(md5Hex(""), "d41d8cd98f00b204e9800998ecf8427e");
    assert.equal(md5Hex("abc"), "900150983cd24fb0d6963f7d28e17f72");
    assert.equal(
      md5Hex("The quick brown fox jumps over the lazy dog"),
      "9e107d9d372bb6826bd81d3542a419d6",
    );
  });

  test("与 node:crypto 一致", () => {
    for (const text of [
      "路漫漫",
      "1735660800Lmm2026@VipS3cr3t!Kx9PqZ",
      "x".repeat(1000),
    ]) {
      assert.equal(
        md5Hex(text),
        createHash("md5").update(text, "utf8").digest("hex"),
      );
    }
  });
});

describe("AES-128", () => {
  test("CBC + PKCS7 与 node:crypto 互通", () => {
    for (const length of [0, 1, 15, 16, 17, 64, 1000]) {
      const key = randomBytes(16);
      const iv = randomBytes(16);
      const plaintext = new Uint8Array(randomBytes(length));

      const nodeCipher = createCipheriv("aes-128-cbc", key, iv);
      const expected = Buffer.concat([
        nodeCipher.update(Buffer.from(plaintext)),
        nodeCipher.final(),
      ]);

      const actual = aes128CbcEncryptPkcs7(
        plaintext,
        new Uint8Array(key),
        new Uint8Array(iv),
      );
      assert.deepEqual(Array.from(actual), Array.from(expected));

      const decrypted = aes128CbcDecryptPkcs7(
        actual,
        new Uint8Array(key),
        new Uint8Array(iv),
      );
      assert.deepEqual(Array.from(decrypted), Array.from(plaintext));
    }
  });

  test("可以解密 node:crypto 生成的站点 token", () => {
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
    const decrypted = aes128CbcDecryptPkcs7(new Uint8Array(encrypted), key, iv);
    assert.equal(utf8Decode(decrypted), token);
  });

  test("拒绝无效的 PKCS7 填充", () => {
    const key = randomBytes(16);
    const iv = randomBytes(16);
    const ciphertext = randomBytes(32);
    assert.throws(() =>
      aes128CbcDecryptPkcs7(
        new Uint8Array(ciphertext),
        new Uint8Array(key),
        new Uint8Array(iv),
      ),
    );
  });

  test("拒绝非 16 字节密钥和 IV", () => {
    assert.throws(() =>
      aes128CbcEncryptPkcs7(
        new Uint8Array(3),
        new Uint8Array(15),
        new Uint8Array(16),
      ),
    );
    assert.throws(() =>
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
});
