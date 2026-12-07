/** 测试使用的 MacCMS 风格页面。只保留插件用到的结构。 */

function card(options: {
  id: string;
  title: string;
  label?: string;
  cover?: string;
}): string {
  const cover = options.cover ?? `https://img.example/${options.id}.jpg`;
  const label = options.label
    ? `<div class="absolute-bottom-right"><span class="label">${options.label}</span></div>`
    : "";
  return `
    <div class="video-img-box">
      <div class="img-box">
        <a href="/detail/${options.id}.html">
          <img data-src="${cover}" src="/static/placeholder.png" />
          ${label}
        </a>
      </div>
      <div class="detail"><h6><a href="/detail/${options.id}.html">${options.title}</a></h6></div>
    </div>`;
}

function section(title: string, cards: string): string {
  return `
    <section class="pb-e-lg-40">
      <div class="title-with-more">
        <div class="title-box"><h3 class="h3-md">${title}</h3></div>
        <a class="more" href="/label/new.html">更多</a>
      </div>
      <div class="module-list">${cards}</div>
    </section>`;
}

export const HOME_HTML = `<!DOCTYPE html>
<html>
<head><title>路漫漫在线动漫-在线动画</title></head>
<body>
<div id="site-content">
  <div class="container">
    ${section(
      "精选推荐",
      [
        card({ id: "1773", title: "吞噬星空", label: "更新至252话" }),
        card({ id: "6046", title: "仙逆", label: "更新至169话" }),
      ].join(""),
    )}
    ${section(
      "最近更新",
      [
        card({ id: "8321", title: "魔女与恋爱药", label: "更新至9话" }),
        card({ id: "8259", title: "永夜之王·AI漫剧", label: "更新至31话" }),
      ].join(""),
    )}
  </div>
</div>
</body>
</html>`;

export const SEARCH_HTML = `<!DOCTYPE html>
<html>
<head><title>搜索 吞噬星空 - 路漫漫</title></head>
<body>
<div id="site-content">
  <div id="list_videos_common_videos_list">
    <div id="mdym">
      ${card({ id: "1773", title: "吞噬星空", label: "更新至252话" })}
      ${card({ id: "8368", title: "斗破苍穹剧场版", label: "HD高清" })}
    </div>
  </div>
</div>
</body>
</html>`;

export const CATALOG_FILTERED_HTML = `<!DOCTYPE html>
<html>
<head><title>最近更新 - 路漫漫</title></head>
<body>
<div id="site-content">
  <div id="list_videos_common_videos_list">
    <div id="mdym">
      ${card({ id: "9001", title: "某短剧·AI漫剧", label: "更新至3话" })}
      ${card({ id: "9002", title: "另一部·动态漫", label: "全12话" })}
    </div>
    <ul class="pagination">
      <li class="page-item active"><span class="page-link active">1</span></li>
      <li class="page-item"><a class="page-link" href="/vod/search/by/time/page/2.html">2</a></li>
      <li class="page-item"><a class="page-link" href="/vod/search/by/time/page/9.html">尾页</a></li>
    </ul>
  </div>
</div>
</body>
</html>`;

export const CATALOG_PAGE2_HTML = `<!DOCTYPE html>
<html>
<head><title>最近更新 第2页 - 路漫漫</title></head>
<body>
<div id="site-content">
  <div id="list_videos_common_videos_list">
    <div id="mdym">
      ${card({ id: "1773", title: "吞噬星空", label: "更新至252话" })}
    </div>
    <ul class="pagination">
      <li class="page-item"><a class="page-link" href="/vod/search/by/time/page/1.html">1</a></li>
      <li class="page-item active"><span class="page-link active">2</span></li>
      <li class="page-item"><a class="page-link" href="/vod/search/by/time/page/3.html">3</a></li>
    </ul>
  </div>
</div>
</body>
</html>`;

export const DETAIL_HTML = `<!DOCTYPE html>
<html>
<head><title>吞噬星空 - 路漫漫</title></head>
<body>
<div id="site-content">
  <div class="detail">
    <section>
      <div class="infobox">
        <div class="module-item-pic">
          <img src="https://img.example/cover-1773.jpg" />
        </div>
        <div class="video-info">
          <div class="video-info-header">
            <h1 class="page-title">吞噬星空</h1>
            <div class="video-subtitle">更新至252话</div>
            <div class="video-info-aux">
              <a class="tag-link" href="/type/1.html">国产动漫</a>
              <a class="tag-link" href="/type/2.html">科幻</a>
              <div class="tag-link"><a href="/vod/show/id/1/year/2023.html">2023</a></div>
              <div class="tag-link"><a href="/vod/show/area/1.html">中国大陆</a><span class="slash">/</span><a href="/vod/show/class/1.html">奇幻</a></div>
            </div>
          </div>
          <div class="video-info-main">
            <div class="video-info-items">导演: 某某</div>
            <div class="video-info-items">声优: 罗峰 / 洪 / 雷神</div>
            <div class="video-info-items">上映: 2023-09-25</div>
            <div class="video-info-items">集数: 更新至252话</div>
            <div class="video-info-items">片长: 25分钟</div>
            <div class="video-info-items">剧情: 地球少年罗峰的故事。</div>
          </div>
        </div>
      </div>
    </section>
    <section class="video-info">
      <div class="playlist">
        <div class="module-heading">
          <div class="module-tab module-player-tab">
            <div class="module-tab-items">
              <div class="module-tab-content">
                <div class="module-tab-item tab-item">lmm</div>
                <div class="module-tab-item tab-item">量子</div>
              </div>
            </div>
          </div>
        </div>
        <div class="module-list module-player-list">
          <div class="module-blocklist">
            <a href="/play/8266_1_1.html">第1集</a>
            <a href="/play/8266_1_2.html">第2集</a>
          </div>
        </div>
        <div class="module-list module-player-list">
          <div class="module-blocklist">
            <a href="/play/8266_2_1.html">第1集</a>
          </div>
        </div>
      </div>
    </section>
    ${section("相关推荐", card({ id: "289", title: "凡人修仙传", label: "更新至202话" }))}
    <div class="right-sidebar">
      ${card({ id: "6995", title: "牧神记", label: "更新至111话" })}
    </div>
  </div>
</div>
</body>
</html>`;

const DIRECT_PLAYER = JSON.stringify({
  flag: "play",
  encrypt: 0,
  url: "https://media.example/vod/index.m3u8",
  url_next: "",
  from: "hls",
  server: "",
  note: "",
  id: "8266",
  sid: 1,
  nid: 1,
}).replace(/"/g, "&quot;");

export const PLAY_DIRECT_HTML = `<!DOCTYPE html>
<html><head><title>吞噬星空 第1集</title></head>
<body>
<script type="text/javascript">var player_aaaa=${DIRECT_PLAYER.replace(/&quot;/g, '"')}</script>
</body></html>`;

const ENCRYPTED_URL = Buffer.from(
  "https://media.example/encrypted/index.m3u8",
  "utf8",
).toString("base64");
export const PLAY_ENCRYPTED_HTML = `<!DOCTYPE html>
<html><head><title>吞噬星空 第2集</title></head>
<body>
<script type="text/javascript">var player_aaaa=${JSON.stringify({
  flag: "play",
  encrypt: 2,
  url: ENCRYPTED_URL,
  url_next: "",
  from: "",
  server: "",
})}</script>
</body></html>`;

export const PLAY_TRUNCATED_HTML = `<!DOCTYPE html>
<html><head><title>吞噬星空 第4集</title></head>
<body>
<script type="text/javascript">var player_aaaa=${JSON.stringify({
  flag: "play",
  encrypt: 0,
  url: "https://media.example/vod/index.m3u8&auth=expired",
  url_next: "",
  from: "hls",
  server: "",
})}</script>
</body></html>`;

export const VXDEV_PLAY_HTML = `<!DOCTYPE html>
<html><head><title>吞噬星空 第3集</title></head>
<body>
<script type="text/javascript">var player_aaaa=${JSON.stringify({
  flag: "play",
  encrypt: 0,
  url: "vx-token-video-id",
  url_next: "",
  from: "vxdev",
  server: "",
})}</script>
</body></html>`;

export function yunPageHtml(token: string): string {
  return `<!DOCTYPE html>
<html><head><title>云解析</title></head>
<body>
<script type="text/javascript">
var vid = "vid-123";
var t = "t-456";
var token = "${token}";
var act = "0";
var play = "1";
$.post("/player/api.php",{"vid":vid,"t":t,"token":getc(token),"act":act,"play":play}
</script>
</body></html>`;
}

export const API_RESPONSE_JSON = JSON.stringify({
  code: 200,
  msg: "",
  ext: "",
  referer: "never",
  url: "https://media.example/final/index.m3u8",
});

export const VERIFY_HTML = `<!DOCTYPE html>
<html>
<head><title>身份验证 - 路漫漫</title></head>
<body>
<div class="verify-box">请完成身份验证后继续访问。</div>
</body>
</html>`;

export const MAC_MESSAGE_HTML = `<!DOCTYPE html>
<html><head><title>路漫漫</title></head>
<body>
<div class="mac_msg_jump">
  <div class="msg_jump_tit">温馨提示</div>
  <div class="title">站点维护中</div>
  <div class="text">请稍后再访问</div>
</div>
</body></html>`;

/** 1x1 PNG，用来模拟验证码图片。 */
export const CAPTCHA_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
