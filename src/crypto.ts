import { codec, crypto } from "@plugscape/sdk";

/**
 * UTF-8、Base64、MD5 与 AES 全部使用宿主提供的浏览器风格 API 或 SDK 原生接口。
 * 插件不再打包第三方加解密库。
 */

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder("utf-8");
const HEX = "0123456789abcdef";

export function utf8Encode(value: string): Uint8Array {
  return textEncoder.encode(value);
}

export function utf8Decode(bytes: Uint8Array): string {
  return textDecoder.decode(bytes);
}

/**
 * 归一化 Base64 输入：去掉所有空白、URL-safe 字符转标准表、补齐填充。
 * `codec` 只忽略 ASCII 空白，而旧逻辑的 `\s` 更宽，这里统一在 JS 侧处理。
 */
export function normalizeBase64Input(value: string): string {
  const cleaned = value
    .replace(/\s+/g, "")
    .replace(/-/g, "+")
    .replace(/_/g, "/");
  return cleaned.padEnd(Math.ceil(cleaned.length / 4) * 4, "=");
}

/** 二进制转 Base64，由宿主编码为标准带填充形式。 */
export async function base64Encode(bytes: Uint8Array): Promise<string> {
  return codec.encodeBase64(bytes);
}

/** Base64 转二进制，兼容 URL-safe 字母表、空白字符和缺省填充。 */
export async function base64Decode(value: string): Promise<Uint8Array> {
  return codec.decodeBase64(normalizeBase64Input(value));
}

export function bytesToHex(bytes: Uint8Array): string {
  let hex = "";
  for (const byte of bytes) {
    hex += HEX[byte >> 4] ?? "0";
    hex += HEX[byte & 0x0f] ?? "0";
  }
  return hex;
}

export function hexToBytes(value: string): Uint8Array {
  if (value.length % 2 !== 0 || !/^[0-9a-f]*$/i.test(value)) {
    throw new Error("十六进制字符串格式无效");
  }
  const bytes = new Uint8Array(value.length / 2);
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Number.parseInt(value.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes;
}

export async function md5Bytes(
  input: string | Uint8Array,
): Promise<Uint8Array> {
  return crypto.digest(
    "MD5",
    typeof input === "string" ? utf8Encode(input) : input,
  );
}

export async function md5Hex(input: string | Uint8Array): Promise<string> {
  return bytesToHex(await md5Bytes(input));
}

function toKeyBytes(value: string | Uint8Array): Uint8Array {
  return typeof value === "string" ? utf8Encode(value) : value;
}

function assertIv(iv: Uint8Array): void {
  if (iv.length !== 16) {
    throw new Error("AES-CBC 的 IV 必须为 16 字节");
  }
}

function assertKey(key: Uint8Array): void {
  if (key.length !== 16) {
    throw new Error("AES-128 的密钥必须为 16 字节");
  }
}

/** AES-128-CBC 加密并使用 PKCS7 填充，供测试和少量兼容场景使用。 */
export async function aes128CbcEncryptPkcs7(
  plaintext: Uint8Array,
  key: string | Uint8Array,
  iv: string | Uint8Array,
): Promise<Uint8Array> {
  const keyBytes = toKeyBytes(key);
  const ivBytes = toKeyBytes(iv);
  assertKey(keyBytes);
  assertIv(ivBytes);
  return crypto.encrypt(
    { name: "AES-CBC", iv: ivBytes, padding: "pkcs7" },
    keyBytes,
    plaintext,
  );
}

/** AES-128-CBC 解密并去掉 PKCS7 填充。 */
export async function aes128CbcDecryptPkcs7(
  ciphertext: Uint8Array,
  key: string | Uint8Array,
  iv: string | Uint8Array,
): Promise<Uint8Array> {
  const keyBytes = toKeyBytes(key);
  const ivBytes = toKeyBytes(iv);
  assertKey(keyBytes);
  assertIv(ivBytes);
  if (ciphertext.length === 0 || ciphertext.length % 16 !== 0) {
    throw new Error("AES-CBC 密文长度无效");
  }
  try {
    return await crypto.decrypt(
      { name: "AES-CBC", iv: ivBytes, padding: "pkcs7" },
      keyBytes,
      ciphertext,
    );
  } catch {
    throw new Error("PKCS7 填充无效或密钥错误");
  }
}
