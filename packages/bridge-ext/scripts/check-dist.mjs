import { readFileSync } from "node:fs";

const read = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8");
const readBuf = (rel) => readFileSync(new URL(rel, import.meta.url));
const src = (rel) => read(`../src/${rel}`);

const manifest = JSON.parse(read("../dist/manifest.json"));
const popup = read("../dist/popup.html");
const background = read("../dist/background.js");
const popupJs = read("../dist/popup.js");

if (manifest.manifest_version !== 3) throw new Error("manifest is not MV3");
if (typeof manifest.description !== "string" || manifest.description.length === 0 || manifest.description.length > 132) {
  throw new Error(`Chrome Web Store requires manifest.description <= 132 chars (got ${manifest.description?.length})`);
}

for (const size of [16, 48, 128]) {
  const rel = manifest.icons?.[String(size)];
  if (rel !== `icons/icon${size}.png`) throw new Error(`manifest missing icons.${size}`);
  const buf = readBuf(`../dist/${rel}`);
  if (buf.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") {
    throw new Error(`${rel} is not a valid PNG`);
  }
  const w = buf.readUInt32BE(16);
  const h = buf.readUInt32BE(20);
  if (w !== size || h !== size) {
    throw new Error(`${rel} dimensions ${w}x${h} != ${size}x${size}`);
  }
}

for (const permission of ["storage", "tabs", "scripting", "alarms"]) {
  if (!manifest.permissions.includes(permission)) throw new Error(`missing permission ${permission}`);
}
if (!manifest.host_permissions.includes("http://127.0.0.1/*")) {
  throw new Error("missing 127.0.0.1 host permission");
}
if (manifest.background?.service_worker !== "background.js") throw new Error("service worker path");
if (manifest.action?.default_popup !== "popup.html") throw new Error("popup path");
if (manifest.content_scripts) throw new Error("fillers use executeScript on demand, not static content_scripts");

for (const host of [
  "https://mp.csdn.net/*",
  "https://editor.csdn.net/*",
  "https://x.com/*",
  "https://twitter.com/*",
  "https://member.bilibili.com/*",
  "https://creator.xiaohongshu.com/*",
  "https://www.zhihu.com/*",
  "https://zhuanlan.zhihu.com/*",
  "https://juejin.cn/*",
  "https://mp.weixin.qq.com/*",
  "https://weibo.com/*",
  "https://passport.weibo.com/*",
  "https://mp.toutiao.com/*",
  "https://web.okjike.com/*",
]) {
  if (!manifest.host_permissions.includes(host)) throw new Error(`missing host permission ${host}`);
}

for (const editorUrl of [
  "https://editor.csdn.net/md/",
  "https://x.com/compose/post",
  "https://member.bilibili.com/york/read-editor",
  "https://creator.xiaohongshu.com/publish/publish?from=menu&target=image",
  "https://zhuanlan.zhihu.com/write",
  "https://juejin.cn/editor/drafts/new",
  "https://mp.weixin.qq.com/cgi-bin/appmsg",
  "https://weibo.com/",
  "https://mp.toutiao.com/profile_v4/graphic/publish",
  "https://web.okjike.com/",
]) {
  if (!background.includes(editorUrl)) {
    throw new Error(`background missing editor URL ${editorUrl}`);
  }
}

for (const snippet of [
  "尚未填写",
  "fill-x",
  "fill-xiaohongshu",
  "fill-bilibili",
  "fill-csdn",
  "fill-zhihu",
  "fill-juejin",
  "fill-wechat",
  "fill-weibo",
  "fill-toutiao",
  "fill-jike",
]) {
  if (!popup.includes(snippet)) throw new Error(`popup missing last fill list (${snippet})`);
}
if (!popupJs.includes("已填入")) throw new Error("popup missing fill status text");
if (!background.includes("luoLastFills")) throw new Error("last fill storage missing");
if (!background.includes("luoSelectorRules")) throw new Error("hot-updatable selector rule cache missing");
if (!popup.includes("配对") || !popup.includes("拉取并填入")) throw new Error("popup copy missing");
if (!popup.includes("popup.js")) throw new Error("popup script missing");
if (!background.includes("/pair") || !background.includes("/pending") || !background.includes("/rules")) {
  throw new Error("background missing bridge paths");
}
if (!background.includes("/report")) throw new Error("background missing report path");
if (!background.includes("luo-auto-pull")) throw new Error("background missing auto-pull alarm");
if (!popupJs.includes("setInterval") || (!popupJs.includes("2000") && !popupJs.includes("2e3"))) {
  throw new Error("popup poll while open is missing");
}

// Source-level scope: only fillers/publish.ts may target a publish control.
const PUBLISH_MARKERS = ["btn-publish", "发布文章", "js_send", "js_submit", "tweetButton", "xhs-publish"];
const FILL_SOURCES = [
  "fillers/types.ts",
  "fillers/inject.ts",
  "fillers/images.ts",
  "fillers/rich-text.ts",
  "fillers/x.ts",
  "fillers/xiaohongshu.ts",
  "fillers/bilibili.ts",
  "fillers/csdn.ts",
  "fillers/zhihu.ts",
  "fillers/juejin.ts",
  "drivers/extended.ts",
  "drivers/registry.ts",
];
for (const file of FILL_SOURCES) {
  const code = src(file);
  for (const marker of PUBLISH_MARKERS) {
    if (code.includes(marker)) throw new Error(`fill code must not target a publish control: ${file} has ${marker}`);
  }
}
const publishSource = src("fillers/publish.ts");
for (const marker of ["tweetButton", "发布文章", "草稿", "__luoPublishRuntime"]) {
  if (!publishSource.includes(marker)) throw new Error(`publish clicker missing ${marker}`);
}
if (/\bcsdn\s*:/.test(publishSource)) throw new Error("publish clicker must not plan CSDN");
if (!background.includes("tweetButton")) throw new Error("background missing the publish clicker");
if (!background.includes("__luoPublishRuntime")) throw new Error("background missing the publish double-click guard");
if (!background.includes("autoPublish")) throw new Error("background missing the auto-publish flag");
if (!background.includes('"csdn"')) throw new Error("background missing the CSDN auto-publish guard");

console.log("extension dist ok: 10-platform dual-engine MV3 package, icons, hot rules, and scoped publish clicker verified");
