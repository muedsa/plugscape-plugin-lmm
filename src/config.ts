import { settings } from "@plugscape/sdk";
import { errorText, logWarn } from "./logger.ts";

export interface PluginConfig {
  /** 是否在卡片角标显示 Bangumi 评分。 */
  showBgmRating: boolean;
  /** 检测到身份验证时，是否先尝试站点提供的自动验证接口。 */
  autoVerify: boolean;
}

export const config: PluginConfig = {
  showBgmRating: true,
  autoVerify: true,
};

/** 在插件 init 中读取宿主保存的设置。未声明的键返回 null，使用默认值。 */
export async function loadConfig(): Promise<void> {
  try {
    const [rating, autoVerify] = await Promise.all([
      settings.get("showBgmRating"),
      settings.get("autoVerify"),
    ]);
    config.showBgmRating = rating !== "false";
    config.autoVerify = autoVerify !== "false";
  } catch (error) {
    // 设置读取失败时沿用默认值，不阻塞插件使用。
    logWarn("读取插件设置失败，使用默认值", { error: errorText(error) });
  }
}
