# plugscape-plugin-lmm

路漫漫在线动漫的 [Plugscape](https://github.com/muedsa/plugscape) 媒体源插件。

## 功能

- **插件首页**：解析站点首页的精选、最近更新、热门影片等栏目，卡片带封面与更新状态。
- **筛选目录**：支持「最近更新 / 最高人气 / 最高评分 / 最多点赞」排序，以及动态漫、AI 漫剧过滤。
- **搜索**：按关键词搜索作品，参与 Plugscape 聚合搜索。
- **详情**：标题、完整分类标签（类型/年份/地区/题材）、声优与剧情简介、上映/集数/片长状态、多播放线路、分集列表和相关推荐；空值或「暂无」字段会被省略。使用主标题与页面别名查询 Bangumi，命中后优先用 `subject.nameCn` 匹配弹幕，并把页面别名与 `subject.name` 作为回退别名，评分写入状态栏，推荐列表同样补充评分。
- **取流**：解析 MacCMS `player_aaaa`，支持直链 MP4/HLS、Base64 加密地址、云解析接口和 AES token 解密。
- **Bangumi 评分**：批量查询并写入卡片角标（`badge`），可在设置中关闭；详情页会合并标题与别名查询，即使关闭评分也保留 `nameCn` 与别名用于弹幕匹配。评分接口失败或超时不会影响列表返回，只是不显示评分。BGM 请求使用插件标识 UA，站点请求统一使用 Chrome UA。
- **身份验证**：站点返回身份验证或搜索验证页时先尝试自动验证接口，成功则重试原请求；失败再使用 Plugscape 自定义页面展示验证码。验证通过后宿主会自动重试刚才失败的操作。
- **App 首页渠道**：提供「精选推荐」「最近更新」「热门影片」「动画电影」四个可订阅渠道（`home-1` ~ `home-4`），内容来自插件首页的前四个视频列表。
- **诊断日志**：初始化、首页/搜索/目录/详情/取流、验证码流程和 BGM 失败都会写入宿主日志；URL 只记录 origin 和 path，查询参数（vid、token 等）不会进入日志。

## 开发

需要 pnpm 12.25.1 与 Node.js 24+。

```sh
pnpm install
pnpm run typecheck
pnpm test
pnpm run build      # 生成 dist/main.js
pnpm run package    # 生成 dist/plugscape-plugin-lmm-1.2.1.zip
```

`@plugscape/sdk` 与 `@plugscape/testing` 来自 GitHub Packages，首次安装需要具有 `read:packages` 权限的 `NODE_AUTH_TOKEN`。项目 `.npmrc` 只声明了 `@muedsa` 的 registry；pnpm 会忽略仓库级的 token 配置，请把 `//npm.pkg.github.com/:_authToken=${NODE_AUTH_TOKEN}` 放进用户级 `.npmrc`，或通过环境变量提供令牌。

构建使用 esbuild；HTML/XML 解析、哈希和加解密都交给宿主原生接口，单文件 ESM 只保留 `@plugscape/sdk` 为外部依赖。

### 测试

测试使用 Vitest。集成测试通过 `@plugscape/testing` 的 `createMockHost` 安装宿主桥，但 HTTP 会直接请求线上站点和 BGM 服务，不再使用 fixture；因此运行测试需要网络，用于及时发现服务端 DOM、API 或业务逻辑变更。宿主原生 DOM 在 Node 测试中由轻量查询模拟替代，页面 HTML 仍来自线上请求。

```sh
pnpm test        # vitest run
pnpm test:watch  # 监听模式
```

`vitest.config.ts` 关闭了测试文件并行，避免多个文件同时安装宿主桥和共享插件模块状态导致干扰。

覆盖：首页、渠道、搜索、目录、详情、BGM 匹配与接口、取流，以及本地加密与编码单元测试。

## 安装

1. 构建并打包：`pnpm run package`。
2. 在 Plugscape 打开「插件源 → 安装插件」，选择 `dist/plugscape-plugin-lmm-1.2.1.zip`。
3. 启用插件后可「进入」查看插件首页，或在应用首页「管理渠道」订阅「精选推荐」至「动画电影」。

同一插件 ID 安装更高版本即可更新，收藏和观看记录会保留。

## 验证码页面

站点在搜索或目录请求返回「身份验证」页面时：

1. 插件先尝试站点的自动验证接口（设置项「先尝试站点自动验证」）。
2. 自动验证仍被拦截时，插件用当前会话请求验证码图片，创建一次验证码挑战，并抛出 `AUTH_REQUIRED { pageId: "verify", args: { challengeId } }`。
3. 宿主调用 `getPage("verify", { challengeId })`；插件返回 `type: "captcha"` 的 `PageSpec`，图片是 `data:image/png;base64,...`，并通过 `state.challengeId` 把页面绑定到本次挑战。
4. 用户提交时，`onPageEvent` 从 `event.state.challengeId` 找到对应图片，用 `event.values.code` 提交到 `/index.php/ajax/verify_check`；成功后返回 `{ type: "close" }`，宿主重试原操作。
5. 验证码错误会作废旧挑战并刷新图片；「换一张」会创建新挑战；挑战 10 分钟过期，过期后提交会提示重新输入。

验证码图片必须由插件自己请求，才能和后续校验共用 Cookie 会话，因此页面上的图片是内嵌 data URL，而不是站点图片直链。页面实现位于 `src/captcha.ts` 和 `src/pages.ts`。

## 设置项

| 键              | 说明                               | 默认   |
| --------------- | ---------------------------------- | ------ |
| `showBgmRating` | 在卡片角标显示 Bangumi 评分        | `true` |
| `autoVerify`    | 验证码页面前先尝试站点自动验证接口 | `true` |
