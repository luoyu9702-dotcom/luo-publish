import * as obsidian from "obsidian";

export type Locale = "zh" | "en";

let localeOverride: Locale | null = null;

/** Test hook to force a specific UI locale regardless of environment. */
export function setLocaleOverride(next: Locale | null): void {
  localeOverride = next;
}

/**
 * Detect Obsidian's active language (`zh` vs `en`).
 * Uses `obsidian.getLanguage()` (1.8.7+) when present, falls back to
 * `window.localStorage.getItem("language")`, and defaults to `"en"` in a browser
 * renderer or `"zh"` in headless Node tests when unset.
 */
export function currentLocale(): Locale {
  if (localeOverride) return localeOverride;
  const api = obsidian as unknown as { getLanguage?: () => string };
  let raw: string | null = null;
  if (typeof api.getLanguage === "function") {
    try {
      raw = api.getLanguage();
    } catch {
      raw = null;
    }
  }
  if (!raw && typeof globalThis.window !== "undefined") {
    try {
      raw = globalThis.window.localStorage?.getItem("language") ?? null;
    } catch {
      raw = null;
    }
  }
  if (typeof raw === "string" && raw.trim().length > 0) {
    return raw.trim().toLowerCase().startsWith("zh") ? "zh" : "en";
  }
  return typeof globalThis.window !== "undefined" ? "en" : "zh";
}

export function tr(zh: string, en: string, locale: Locale = currentLocale()): string {
  return locale === "en" ? en : zh;
}

export const COPY = {
  commands: {
    ingest: () => tr("入库当前笔记", "Archive current note"),
    createOutbox: () => tr("创建分发任务", "Create draft task"),
    previewOutbox: () => tr("预览分发草稿", "Preview platform drafts"),
    pushDraft: () => tr("推送到浏览器草稿", "Push single platform draft"),
    markPublished: () => tr("标记已发布", "Mark platform as published"),
    copyOpen: () => tr("复制并打开创作页", "Copy draft and open editor"),
    distribute: () => tr("一键分发", "One-click distribute (fill drafts)"),
    publishAll: () => tr("一键发布", "One-click publish"),
    viewStatus: () => tr("查看分发状态", "View distribution status"),
    copyToken: () => tr("复制配对令牌", "Copy pairing token"),
    regenerateToken: () => tr("重新生成配对令牌", "Regenerate pairing token"),
    setupWizard: () => tr("打开配对向导", "Open setup wizard"),
    publishCenter: () => tr("打开发布中心", "Open publish center"),
  },
  settings: {
    onboardingName: () => tr("快速配对向导", "Quick setup wizard"),
    onboardingDesc: () =>
      tr(
        "首次使用？3 步完成配套浏览器扩展安装、令牌复制与本地桥连通自检。",
        "First time here? Pair the companion browser extension and verify the local bridge in 3 steps.",
      ),
    onboardingBtn: () => tr("打开配对向导", "Open setup wizard"),
    bridgeAddressName: () => tr("桥地址", "Bridge address"),
    bridgeAddressDesc: () =>
      tr(
        "扩展配对时填写这个地址（默认固定 27125，冲突自动顺延）。令牌使用命令「复制配对令牌」。",
        "Loopback URL used by the browser extension (defaults to 27125 with automatic fallback).",
      ),
    bridgeStopped: () => tr("桥未启动", "Bridge not running"),
    preferredPortName: () => tr("首选桥端口", "Preferred bridge port"),
    preferredPortDesc: () =>
      tr(
        "范围 1024–65535（默认 27125）。修改后重新加载插件生效。",
        "TCP port range 1024–65535 (default 27125). Reload the plugin after changing.",
      ),
    copyTokenBtn: () => tr("复制配对令牌", "Copy token"),
    workspaceHeading: () => tr("目录与归档", "Folders and archiving"),
    workspaceDesc: () =>
      tr(
        "默认无需入库，任何 Markdown 笔记都可以直接创建草稿或一键分发。",
        "Any Markdown note can be distributed directly without archiving first.",
      ),
    outboxDirName: () => tr("草稿输出目录", "Draft output folder"),
    outboxDirDesc: () =>
      tr(
        "库内相对路径，存放各平台草稿与 status.json（默认 raw/outbox）。",
        "Vault-relative folder storing per-platform drafts and status.json (default raw/outbox).",
      ),
    enableIngestName: () => tr("启用知识库归档（入库）", "Enable knowledge-base archiving"),
    enableIngestDesc: () =>
      tr(
        "可选：开启后可使用「入库当前笔记」将原文归档到原文目录并生成索引与日志。",
        "Optional: enable the archive command to copy notes into a raw folder and update wiki index/log.",
      ),
    requireIngestName: () => tr("分发前强制要求已入库", "Require archiving before distribution"),
    requireIngestDesc: () =>
      tr(
        "开启后，未入库的笔记在执行一键分发/发布前会提示先入库。",
        "Block one-click distribute and publish until the active note has an archived raw copy.",
      ),
    rawDirName: () => tr("归档原文目录", "Archived raw folder"),
    rawDirDesc: () =>
      tr(
        "按领域存放原文副本的库内目录（默认 raw/sources）。",
        "Vault-relative folder storing archived raw copies by category (default raw/sources).",
      ),
    wikiDirName: () => tr("归档索引目录", "Archive index folder"),
    wikiDirDesc: () =>
      tr(
        "存放摘要、index.md 和 log.md 的库内目录（默认 wiki）。",
        "Vault-relative folder storing summaries, index.md, and log.md (default wiki).",
      ),
    domainsName: () => tr("入库领域列表", "Archive categories"),
    domainsDesc: () =>
      tr(
        "逗号分隔，格式 slug:显示名（例如 tech:技术, notes:笔记, inbox:收件箱）。",
        "Comma-separated list in slug:Label format (for example tech:Tech, notes:Notes, inbox:Inbox).",
      ),
    accountsHeading: () => tr("平台账号", "Platform accounts"),
    accountsDesc: () =>
      tr(
        "这些标识只作备注对照，不代替浏览器登录。",
        "Reference handles for your own notes only; they do not replace signing in inside your browser.",
      ),
    autoPublishHeading: () => tr("自动发布", "Auto-publish"),
    autoPublishDesc: () =>
      tr(
        "默认关闭。开启后，扩展在填入草稿后会直接点击对应平台的发布按钮，发布后无法撤回。请确认浏览器里已登录对应平台，并自行承担发布责任。",
        "Off by default. When enabled, the browser extension clicks the platform publish button right after filling. Publishing cannot be undone.",
      ),
    autoPublishMasterName: () => tr("自动发布总开关", "Enable auto-publish"),
    autoPublishMasterOn: () =>
      tr(
        "已开启：勾选的平台会在填入后自动发布。",
        "Enabled: checked platforms will auto-publish right after draft filling.",
      ),
    autoPublishMasterOff: () =>
      tr(
        "已关闭：所有平台只填入草稿，不点发布。",
        "Disabled: all platforms stop at editable drafts without clicking publish.",
      ),
    autoPublishItemOn: () => tr("开启后该平台自动发布。", "Auto-publish on this platform after filling."),
    autoPublishItemLocked: () => tr("先打开总开关才能设置。", "Turn on the master switch above first."),
    fillOnlyNote: (labels: string) =>
      tr(
        `${labels} 只填入草稿，不提供自动发布；请在编辑器里检查后再手动发布。`,
        `${labels} are always draft-only; review and publish manually in the platform editor.`,
      ),
    subHeading: () => tr("订阅与云端热更新（可选 Pro）", "Subscription and cloud rules (optional Pro)"),
    subDesc: () =>
      tr(
        "Pro 增加微信公众号、微博、今日头条和即刻。免费版无需注册。",
        "Pro adds WeChat, Weibo, Toutiao and Jike. No account needed for Free.",
      ),
    subStatusName: () => tr("当前方案状态", "Current plan"),
    subStartTrialBtn: () => tr("开启 7 天 Pro 试用", "Start 7-day Pro trial"),
    subKeyName: () => tr("订阅密钥（License Key）", "Subscription license key"),
    subKeyDesc: () => tr("粘贴购买后收到的订阅密钥并激活。", "Paste your subscription key to activate Pro on this device."),
    subActivateBtn: () => tr("激活", "Activate"),
    subRefreshBtn: () => tr("刷新订阅", "Refresh"),
    subSyncRulesBtn: () => tr("拉取最新平台规则", "Sync selector rules"),
    subApiName: () => tr("订阅与规则服务地址", "Subscription API endpoint"),
    subApiDesc: () => tr("仅在你填写订阅密钥后才请求此地址（可指向你自部署的 Cloudflare Worker）。", "Contacted only when a license key is saved (supports self-hosted Cloudflare Workers)."),
    subPortalName: () => tr("订阅套餐与账单管理", "Plans and billing"),
    subPricingBtn: () => tr("查看套餐", "View plans"),
    subPortalBtn: () => tr("管理订阅", "Manage billing"),
  },
  wizard: {
    title: () => tr("稿舟 配对向导", "稿舟 setup wizard"),
    intro: () =>
      tr(
        "稿舟 通过本机回环桥（127.0.0.1）把草稿交给浏览器扩展填入各平台编辑器，全程不经过任何外部服务器。",
        "稿舟 sends drafts over a local loopback bridge (127.0.0.1) to the companion browser extension. Your notes never leave your machine.",
      ),
    step1Title: () => tr("第 1 步：安装浏览器扩展", "Step 1: Install the companion browser extension"),
    step1Desc: () =>
      tr(
        "在 Chrome 或 Edge 中安装 稿舟 Bridge（从官网或 GitHub Release 下载 gaozhou-bridge-0.5.1.zip 解压后加载）。确保已在浏览器中登录目标创作平台。",
        "Install 稿舟 Bridge in Chrome or Edge (by loading gaozhou-bridge-0.5.1.zip from GitHub Releases), and sign in to your target platforms.",
      ),
    openReleaseBtn: () => tr("打开扩展下载页", "Get extension"),
    step2Title: () => tr("第 2 步：复制配对令牌", "Step 2: Copy pairing token"),
    step2Desc: (addr: string) =>
      tr(
        `当前本地桥地址：${addr}（扩展默认填入 27125 并支持自动探测端口）。点击下方按钮复制令牌，粘贴到扩展弹窗并点「配对」。`,
        `Active bridge URL: ${addr} (the extension defaults to port 27125 and auto-discovers fallback ports). Copy the token below, paste it into the extension popup, and click Pair.`,
      ),
    copyTokenBtn: () => tr("复制配对令牌", "Copy pairing token"),
    step3Title: () => tr("第 3 步：自检本地桥连通性", "Step 3: Verify local bridge health"),
    step3Desc: () =>
      tr(
        "点击自检验证本机回环服务与令牌握手是否正常。",
        "Run a loopback handshake check to confirm the bridge server and token are ready.",
      ),
    testBtn: () => tr("自检本地桥", "Test local bridge"),
    testOk: (port: number, ver: number) =>
      tr(
        `本地桥运行正常（127.0.0.1:${port}，协议 v${ver}）。现在可以在任意笔记运行「一键分发」！`,
        `Local bridge is healthy (127.0.0.1:${port}, protocol v${ver}). You can now run One-click distribute on any note!`,
      ),
    testOffline: () => tr("本地桥尚未启动，请重载插件或检查端口占用。", "Local bridge is offline. Reload the plugin or check port availability."),
    testFail: (reason: string) => tr(`自检未通过：${reason}`, `Self-test failed: ${reason}`),
    closeBtn: () => tr("完成", "Done"),
  },
} as const;
