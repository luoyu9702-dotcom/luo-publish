import { readFileSync } from "node:fs";

const js = readFileSync(new URL("../main.js", import.meta.url), "utf8");
const manifest = JSON.parse(
  readFileSync(new URL("../manifest.json", import.meta.url), "utf8"),
);

if (manifest.id !== "luo-publish") {
  throw new Error(`manifest id is ${manifest.id}, expected luo-publish`);
}
if (manifest.isDesktopOnly !== true) {
  throw new Error("manifest isDesktopOnly must be true");
}
if (typeof manifest.description !== "string" || manifest.description.length > 250 || !manifest.description.endsWith(".")) {
  throw new Error("manifest description must be <= 250 chars and end with a period");
}

for (const snippet of [
  "入库当前笔记",
  "创建分发任务",
  "复制配对令牌",
  "重新生成配对令牌",
  "推送到浏览器草稿",
  "标记已发布",
  "复制并打开创作页",
  "https://x.com/compose/post",
  "https://editor.csdn.net/md/",
  "127.0.0.1",
  "push-queue.json",
  "桥地址",
  "平台账号",
  "one-click-distribute",
  "一键分发",
  "one-click-publish",
  "一键发布",
  "自动发布总开关",
  "尚未开启自动发布",
  "setHeading",
  "requestUrl",
]) {
  if (!js.includes(snippet)) {
    throw new Error(`main.js is missing ${JSON.stringify(snippet)}`);
  }
}

for (const forbidden of [
  "luo-ping",
  "luo-publish ok",
  "Access-Control-Allow-Origin\":\"*\"",
  "Access-Control-Allow-Origin\": \"*\"",
  'createEl("h1"',
  'createEl("h2"',
  'createEl("h3"',
  "LPPRO1",
  "od-one-click-publish",
  "create-outbox-od",
  "od-mark-published",
  "send-tg",
  "api.telegram.org",
  "requirePro",
  "publish-accounts",
]) {
  if (js.includes(forbidden)) {
    throw new Error(`store main.js must not contain ${JSON.stringify(forbidden)}`);
  }
}

console.log("plugin bundle ok: store compliance guards, commands, and bridge endpoints verified");
