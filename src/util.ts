/** 与宿主和站点交互时共用的小工具。 */

export function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

/** 把相对地址补全为绝对地址，供宿主直接加载图片。 */
export function absolutizeUrl(value: string, base: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.startsWith("//")) return `https:${trimmed}`;
  try {
    return new URL(trimmed, `${base}/`).href;
  } catch {
    return trimmed;
  }
}

/** 只保留地址的路径部分，用作跨域名稳定的作品 ID。 */
export function toPath(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  try {
    if (/^https?:\/\//i.test(trimmed)) {
      const url = new URL(trimmed);
      return `${url.pathname}${url.search}`;
    }
  } catch {
    return trimmed;
  }
  return trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
}

/** 从分集地址里解析第几集，例如 /play/8266_3_1.html 得到 1。 */
export function episodeNumberFromPath(path: string): number | null {
  const clean = path.split(/[?#]/)[0] ?? path;
  const match = /_(\d+)\.html?$/i.exec(clean);
  if (!match) return null;
  const value = Number(match[1]);
  return Number.isFinite(value) ? value : null;
}

export function firstNumber(value: string): number | null {
  const match = /\d+/.exec(value);
  if (!match) return null;
  const number = Number(match[0]);
  return Number.isFinite(number) ? number : null;
}
