/**
 * Single source of truth for platform metadata.
 *
 * Everything that differs per platform — label, tier, content kind, editor URL,
 * title/body limits, image limits, rendering mode, auto-publish eligibility, and
 * manual pre-publish checklists — lives here.
 */
export type Platform =
  | "x"
  | "xiaohongshu"
  | "bilibili"
  | "csdn"
  | "zhihu"
  | "juejin"
  | "wechat"
  | "weibo"
  | "toutiao"
  | "jike";

export type PlatformTier = "free" | "pro";
export type ContentKind = "article" | "card-note" | "short-post";
export type FormatMode = "plain" | "markdown" | "semantic-html" | "inline-css-html";

export type PlatformLimits = {
  title?: number;
  body?: number;
  weightedBody?: boolean;
  minBody?: number;
};

export type PlatformMeta = {
  id: Platform;
  label: string;
  labelEn: string;
  tier: PlatformTier;
  contentKind: ContentKind;
  /** How the note body should be formatted for this editor. */
  formatMode: FormatMode;
  /** Where the extension opens the editor for this platform. */
  composeUrl: string;
  limits: PlatformLimits;
  /** The extension can drive a real file input on this platform. */
  supportsImages: boolean;
  /** Maximum number of images uploaded automatically on this platform. */
  maxImages: number;
  /** Allowed to auto-click publish. Fill-only platforms always stop at draft. */
  autoPublishable: boolean;
  /** Items the user should verify/select manually in the web editor before clicking Publish. */
  manualSteps: readonly string[];
  manualStepsEn: readonly string[];
};

export const PLATFORM_META: readonly PlatformMeta[] = [
  {
    id: "x",
    label: "X",
    labelEn: "X",
    tier: "free",
    contentKind: "short-post",
    formatMode: "plain",
    composeUrl: "https://x.com/compose/post",
    limits: { body: 280, weightedBody: true },
    supportsImages: true,
    maxImages: 4,
    autoPublishable: true,
    manualSteps: ["确认配图顺序与 280 字符上限（URL 固定计 23 字符）"],
    manualStepsEn: ["Verify image order and 280 weighted-char limit (URLs count as 23)"],
  },
  {
    id: "xiaohongshu",
    label: "小红书",
    labelEn: "Xiaohongshu",
    tier: "free",
    contentKind: "card-note",
    formatMode: "plain",
    composeUrl: "https://creator.xiaohongshu.com/publish/publish?from=menu&target=image",
    limits: { title: 20, body: 1000 },
    supportsImages: true,
    maxImages: 9,
    autoPublishable: true,
    manualSteps: ["核对封面与卡片图顺序", "在正文末尾点选蓝字话题胶囊", "按需勾选原创声明/合集"],
    manualStepsEn: ["Check cover & card order", "Convert #hashtags into clickable topic pills", "Set originality/collection if needed"],
  },
  {
    id: "bilibili",
    label: "B站专栏",
    labelEn: "Bilibili Column",
    tier: "free",
    contentKind: "article",
    formatMode: "semantic-html",
    composeUrl: "https://member.bilibili.com/york/read-editor",
    limits: { title: 40, minBody: 200 },
    supportsImages: false,
    maxImages: 0,
    autoPublishable: true,
    manualSteps: ["上传专栏头图/封面", "选择专栏分类", "补传本地图片（确认正文满 200 字）"],
    manualStepsEn: ["Upload column cover image", "Select column category", "Upload local images manually (min 200 chars)"],
  },
  {
    id: "csdn",
    label: "CSDN",
    labelEn: "CSDN",
    tier: "free",
    contentKind: "article",
    formatMode: "markdown",
    composeUrl: "https://editor.csdn.net/md/",
    limits: { title: 100 },
    supportsImages: false,
    maxImages: 0,
    autoPublishable: false,
    manualSteps: ["选择文章标签（至少 1 个）与分类专栏", "填写摘要并勾选原创声明"],
    manualStepsEn: ["Add at least 1 tag and column category", "Fill summary and originality declaration"],
  },
  {
    id: "zhihu",
    label: "知乎",
    labelEn: "Zhihu",
    tier: "free",
    contentKind: "article",
    formatMode: "semantic-html",
    composeUrl: "https://zhuanlan.zhihu.com/write",
    limits: { title: 100 },
    supportsImages: false,
    maxImages: 0,
    autoPublishable: false,
    manualSteps: ["按需上传文章封面图", "绑定至少 1 个话题标签"],
    manualStepsEn: ["Upload cover image if needed", "Attach at least 1 topic tag"],
  },
  {
    id: "juejin",
    label: "掘金",
    labelEn: "Juejin",
    tier: "free",
    contentKind: "article",
    formatMode: "markdown",
    composeUrl: "https://juejin.cn/editor/drafts/new",
    limits: { title: 100 },
    supportsImages: false,
    maxImages: 0,
    autoPublishable: false,
    manualSteps: ["选择文章分类与标签", "补全 50–100 字文章摘要"],
    manualStepsEn: ["Select category and tags", "Fill 50–100 char article summary"],
  },
  {
    id: "wechat",
    label: "微信公众号",
    labelEn: "WeChat Official Account",
    tier: "pro",
    contentKind: "article",
    formatMode: "inline-css-html",
    composeUrl:
      "https://mp.weixin.qq.com/cgi-bin/appmsg?t=media/appmsg_edit_v2&action=edit&isNew=1&type=10&createType=100&lang=zh_CN",
    limits: { title: 64 },
    supportsImages: false,
    maxImages: 0,
    autoPublishable: false,
    manualSteps: ["上传 2.35:1 封面图", "填写摘要、作者并勾选原创声明", "单张文末配图请核对上传结果，其余插图需手动补传"],
    manualStepsEn: ["Upload 2.35:1 cover image", "Fill summary, author, and originality", "Check the final image and add other illustrations manually"],
  },
  {
    id: "weibo",
    label: "微博",
    labelEn: "Weibo",
    tier: "pro",
    contentKind: "short-post",
    formatMode: "plain",
    composeUrl: "https://weibo.com/",
    limits: { body: 2000 },
    supportsImages: true,
    maxImages: 9,
    autoPublishable: false,
    manualSteps: ["核对 #话题# 双井号闭合格式与配图顺序"],
    manualStepsEn: ["Verify closed #topic# tags and image order"],
  },
  {
    id: "toutiao",
    label: "今日头条",
    labelEn: "Toutiao",
    tier: "pro",
    contentKind: "article",
    formatMode: "semantic-html",
    composeUrl: "https://mp.toutiao.com/profile_v4/graphic/publish",
    limits: { title: 30 },
    supportsImages: false,
    maxImages: 0,
    autoPublishable: false,
    manualSteps: ["选择封面展示方式（无图/单图/三图）", "核对 2–30 字标题与原创声明"],
    manualStepsEn: ["Select cover layout (none/single/triple)", "Verify 2–30 char title and originality"],
  },
  {
    id: "jike",
    label: "即刻",
    labelEn: "Jike",
    tier: "pro",
    contentKind: "short-post",
    formatMode: "plain",
    composeUrl: "https://web.okjike.com/",
    limits: { body: 2000 },
    supportsImages: true,
    maxImages: 9,
    autoPublishable: false,
    manualSteps: ["必选发布圈子（Topic）", "核对配图后点击发布"],
    manualStepsEn: ["Select a Topic (required on Jike)", "Verify images before posting"],
  },
];

export const ALL_PLATFORMS: readonly Platform[] = PLATFORM_META.map((meta) => meta.id);
export const FREE_PLATFORMS: readonly Platform[] = PLATFORM_META.filter((m) => m.tier === "free").map((m) => m.id);
export const PRO_PLATFORMS: readonly Platform[] = PLATFORM_META.filter((m) => m.tier === "pro").map((m) => m.id);

/** Default standard distribution set (the 6 free platforms). */
export const PLATFORMS: readonly Platform[] = FREE_PLATFORMS;

export const PLATFORM_LABEL: Record<Platform, string> = Object.fromEntries(
  PLATFORM_META.map((meta) => [meta.id, meta.label]),
) as Record<Platform, string>;

export const COMPOSE_URLS: Record<Platform, string> = Object.fromEntries(
  PLATFORM_META.map((meta) => [meta.id, meta.composeUrl]),
) as Record<Platform, string>;

export const PLATFORM_LIMITS: Record<Platform, PlatformLimits> = Object.fromEntries(
  PLATFORM_META.map((meta) => [meta.id, meta.limits]),
) as Record<Platform, PlatformLimits>;

export const ACCOUNT_FIELDS: { id: Platform; label: string; tier: PlatformTier }[] = PLATFORM_META.map((meta) => ({
  id: meta.id,
  label: meta.label,
  tier: meta.tier,
}));

export function isProPlatform(id: Platform): boolean {
  return platformMeta(id).tier === "pro";
}

export function platformMeta(id: Platform): PlatformMeta {
  const found = PLATFORM_META.find((meta) => meta.id === id);
  if (!found) throw new Error(`未知平台：${id}`);
  return found;
}
