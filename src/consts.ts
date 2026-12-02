/** 站点常量。按需求先固定站点地址，不再做地址探测或远程配置拉取。 */

export const SITE_URL = "https://www.lmm21.com";

/** 云解析站点，播放地址二次解析时使用。 */
export const YUN_SITE = "yun.92cj.com";

/** 播放地址解密密钥，格式为 [key, iv]，均来自 lmm-plugin 的 key 文件。 */
export const PLAY_KEYS: ReadonlyArray<readonly [string, string]> = [
  ["&_MP&GzFSu8M_jkp", "4wcyIgh+#gKDv(RC"],
  ["#St+IVGH0rCIxcg*", "0S_=7BR4S-bg7Ol@"],
];

export const CHROME_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/118.0.0.0 Safari/537.36";

/** 站点图片防盗链所需的请求头（宿主 Image.headers）。 */
export const IMAGE_HEADERS: Record<string, string> = {
  Referer: `${SITE_URL}/`,
  "User-Agent": CHROME_USER_AGENT,
};

export const SEC_CH_UA =
  '"Chromium";v="118", "Google Chrome";v="118", "Not?A_Brand";v="99"';

/** 站点返回新番或搜索结果后再等待的时间，避免验证刚写入会话就被拒绝。 */
export const SEARCH_RETRY_DELAY_MS = 3100;

/** 单次网络请求上限。宿主默认调用时限 30 秒，用户还可以调高。 */
export const REQUEST_TIMEOUT_MS = 20_000;

/** 评分只是增强信息，最长等待 10 秒，避免拖慢首页和搜索。 */
export const BGM_TIMEOUT_MS = 10_000;

export const CARD_ASPECT = 16 / 9;
export const POSTER_ASPECT = 106 / 150;

export const BGM_RATING_ENDPOINT =
  "https://bgm.muedsa.com/api/v1/ratings/batch";
/** BGM 评分服务用这个 UA 识别调用方插件。 */
export const BGM_RATING_USER_AGENT =
  "muedsa/plugscape-plugin-lmm (https://github.com/muedsa/plugscape-plugin-lmm)";
export const BGM_BATCH_SIZE = 20;

/** 不同播放器来源的解析页模板，占位符在运行时替换。 */
export const PLAYER_CONFIG_MAP: Readonly<Record<string, string>> = {
  dpmp4: "https://{yunSite}/mp4hls/?type=mp4&vid={url}&referer={referer}",
  dpwxv: "https://{yunSite}/yunbox/?type=wxv&vid={url}&referer={referer}",
  hls: "https://{yunSite}/mp4hls/?type=hls&vid={url}&referer={referer}",
  iqiyi: "https://{yunSite}/iqiyi.php?url={url}",
  migu: "https://{yunSite}/yunbox/?type=migu&vid={url}&referer={referer}",
  pptv: "https://{yunSite}/yunbox/?type=pptv&vid={url}&referer={referer}",
  qqcd: "https://{yunSite}/yunbox/?type=qqcd&vid={url}&referer={referer}",
  qqqy: "https://{yunSite}/yunbox/?type=qqqy&vid={url}&referer={referer}",
  qxyun: "https://{yunSite}/yunbox/?type=qxyun&vid={url}&referer={referer}",
  svod: "https://{yunSite}/yunbox/?type=svod&vid={url}&referer={referer}",
  tudou: "https://{yunSite}/acfun58.php?id={url}&referer={referer}",
  tv189: "https://{yunSite}/189tv/?vid={url}&referer={referer}",
  vxdev: "https://{yunSite}/yunbox/?type=vxdev&vid={url}&referer={referer}",
  xgvxcd: "https://{yunSite}/yunbox/?type=vxcd&vid={url}&referer={referer}",
  xigua: "https://{yunSite}/189tv/?type=xgsp&vid={url}&referer={referer}",
  ykbox: "https://{yunSite}/404.php?host=4khls&vid={url}&referer={referer}",
};
