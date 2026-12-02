import { defineSource } from "@plugscape/sdk";
import { catalog, catalogConfig } from "./catalog.ts";
import { getChannel } from "./channels.ts";
import { config, loadConfig } from "./config.ts";
import { getDetail } from "./detail.ts";
import { home } from "./home.ts";
import { logInfo } from "./logger.ts";
import { getPage, handlePageEvent } from "./pages.ts";
import { resolvePlay } from "./play.ts";
import { search } from "./search.ts";

/** 路漫漫插件入口：连接宿主生命周期与首页、目录、搜索、详情、取流和验证码页面。 */
export default defineSource({
  async init() {
    await loadConfig();
    logInfo("插件初始化完成", {
      showBgmRating: config.showBgmRating,
      autoVerify: config.autoVerify,
    });
  },
  home,
  getChannel,
  catalogConfig,
  catalog,
  search,
  getDetail,
  resolvePlay,
  getPage,
  onPageEvent: handlePageEvent,
});
