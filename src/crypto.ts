import { cbc } from "@noble/ciphers/aes.js";
import { md5 } from "@noble/hashes/legacy.js";
import {
  bytesToHex as nobleBytesToHex,
  hexToBytes as nobleHexToBytes,
} from "@noble/hashes/utils.js";

/**
 * UTF-8 与 Base64 使用宿主提供的浏览器风格 API（TextEncoder/TextDecoder、atob/btoa）。
 * MD5 和 AES-128-CBC 使用经过审计的 @noble 系列库。
 */

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder("utf-8");

export function utf8Encode(value: string): Uint8Array {
  return textEncoder.encode(value);
}

export function utf8Decode(bytes: Uint8Array): string {
  return textDecoder.decode(bytes);
}

/** 二进制转 Base64。字符串按 Latin-1 构造，分块避免参数过多。 */
export function base64Encode(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x2000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(
      ...bytes.subarray(offset, offset + chunkSize),
    );
  }
  return btoa(binary);
}

/** Base64 转二进制。兼容 URL-safe 字母表、空白字符和缺省填充。 */
export function base64Decode(value: string): Uint8Array {
  const normalized = value
    .replace(/\s+/g, "")
    .replace(/-/g, "+")
    .replace(/_/g, "/");
  // 部分接口返回 URL-safe 或省略填充的 Base64，补齐后再交给 atob。
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

export function bytesToHex(bytes: Uint8Array): string {
  return nobleBytesToHex(bytes);
}

export function hexToBytes(value: string): Uint8Array {
  return nobleHexToBytes(value);
}

export function md5Bytes(input: string | Uint8Array): Uint8Array {
  return md5(typeof input === "string" ? utf8Encode(input) : input);
}

export function md5Hex(input: string | Uint8Array): string {
  return bytesToHex(md5Bytes(input));
}

function toKeyBytes(value: string | Uint8Array): Uint8Array {
  return typeof value === "string" ? utf8Encode(value) : value;
}

function assertIv(iv: Uint8Array): void {
  if (iv.length !== 16) {
    throw new Error("AES-CBC 的 IV 必须为 16 字节");
  }
}

/** AES-128-CBC 加 PKCS7 填充。 */
export function aes128CbcEncryptPkcs7(
  plaintext: Uint8Array,
  key: string | Uint8Array,
  iv: string | Uint8Array,
): Uint8Array {
  const keyBytes = toKeyBytes(key);
  const ivBytes = toKeyBytes(iv);
  assertIv(ivBytes);
  return cbc(keyBytes, ivBytes).encrypt(plaintext);
}

/** AES-128-CBC 解密并去掉 PKCS7 填充。 */
export function aes128CbcDecryptPkcs7(
  ciphertext: Uint8Array,
  key: string | Uint8Array,
  iv: string | Uint8Array,
): Uint8Array {
  const keyBytes = toKeyBytes(key);
  const ivBytes = toKeyBytes(iv);
  assertIv(ivBytes);
  if (ciphertext.length === 0 || ciphertext.length % 16 !== 0) {
    throw new Error("AES-CBC 密文长度无效");
  }
  try {
    return cbc(keyBytes, ivBytes).decrypt(ciphertext);
  } catch {
    throw new Error("PKCS7 填充无效或密钥错误");
  }
}
