import type { DomQueries } from "@plugscape/sdk";

/** 列表卡片共用的提取字段。 */
export const CARD_QUERY = {
  select: ".video-img-box",
  fields: {
    href: { select: ".detail h6 a", read: "attr", attr: "href" },
    title: { select: ".detail h6 a", read: "text" },
    cover: {
      select: ".img-box img",
      read: "attr",
      attr: ["data-src", "data-original", "src"],
    },
    subtitle: {
      select: ".img-box a .absolute-bottom-right .label",
      read: "text",
    },
  },
} as const;

const SECTION_FIELDS = {
  title: { select: ".title-with-more .title-box .h3-md", read: "text" },
} as const;

/** 首页栏目：优先精确容器，同时提取回退容器，避免模板层级变化时多请求一次。 */
export const HOME_QUERY = {
  rows: {
    select: "#site-content > .container > section.pb-e-lg-40",
    fields: SECTION_FIELDS,
    lists: { cards: CARD_QUERY },
  },
  fallbackRows: {
    select: "#site-content section",
    fields: SECTION_FIELDS,
    lists: { cards: CARD_QUERY },
  },
} satisfies DomQueries;

/** 搜索页：优先列表容器内的卡片，找不到时使用整页卡片。 */
export const SEARCH_QUERY = {
  cards: {
    select: "#site-content #list_videos_common_videos_list .video-img-box",
    fields: CARD_QUERY.fields,
  },
  fallbackCards: {
    select: "#site-content .video-img-box",
    fields: CARD_QUERY.fields,
  },
} satisfies DomQueries;

const PAGE_LINK_FIELDS = {
  text: { read: "text" },
  href: { read: "attr", attr: "href" },
} as const;

/** 目录页：卡片与分页链接。 */
export const CATALOG_QUERY = {
  cards: {
    select: "#site-content #list_videos_common_videos_list .video-img-box",
    fields: CARD_QUERY.fields,
  },
  fallbackCards: {
    select: "#site-content .video-img-box",
    fields: CARD_QUERY.fields,
  },
  next: {
    select: "ul.pagination li.page-item.active + li.page-item a.page-link",
    fields: PAGE_LINK_FIELDS,
  },
  links: {
    select: "ul.pagination a.page-link",
    fields: PAGE_LINK_FIELDS,
  },
} satisfies DomQueries;

/** 详情页：信息区、播放列表和推荐区。 */
export const DETAIL_QUERY = {
  info: {
    select:
      "#site-content .detail section .infobox, #site-content .detail .infobox",
    limit: 1,
    fields: {
      title: {
        select: ".video-info .video-info-header .page-title",
        read: "text",
      },
      subtitle: {
        select: ".video-info .video-info-header .video-subtitle",
        read: "text",
      },
      cover: {
        select: ".module-item-pic img",
        read: "attr",
        attr: ["data-src", "data-original", "src"],
      },
    },
    lists: {
      tags: {
        select: ".video-info .video-info-header .video-info-aux a",
        fields: { text: { read: "text" } },
      },
      descriptions: {
        select: ".video-info .video-info-main .video-info-items",
        fields: { text: { read: "text" } },
      },
    },
  },
  playlist: {
    select: "#site-content .detail section.video-info .playlist",
    limit: 1,
    lists: {
      tabs: {
        select:
          ".module-heading .module-tab.module-player-tab .module-tab-items .module-tab-content .module-tab-item.tab-item",
        fields: { text: { read: "text" } },
      },
      lines: {
        select: ".module-list.module-player-list",
        lists: {
          episodes: {
            select: ".module-blocklist a",
            fields: {
              href: { read: "attr", attr: "href" },
              text: { read: "text" },
            },
          },
        },
      },
    },
  },
  rows: {
    select: "#site-content .detail section",
    fields: SECTION_FIELDS,
    lists: { cards: CARD_QUERY },
  },
  sidebar: {
    select: "#site-content .detail .right-sidebar .video-img-box",
    fields: CARD_QUERY.fields,
  },
} satisfies DomQueries;

/** 播放页：只提取 script，播放器参数仍是内嵌 JSON。 */
export const PLAY_QUERY = {
  scripts: {
    select: "script",
    fields: { html: { read: "outerHtml" } },
  },
} satisfies DomQueries;

/** 每个页面都需要读取标题、维护提示和搜索验证标记。 */
export const PAGE_META_QUERY = {
  meta: {
    select: "html",
    fields: {
      title: { select: "title", read: "text" },
      message: { select: ".mac_msg_jump", read: "text" },
      // 搜索验证页的 body 只有这个脚本，正常页面不会加载它。
      searchScript: {
        select: 'script[src*="statics/js/search.js"]',
        read: "attr",
        attr: "src",
      },
    },
  },
} satisfies DomQueries;
