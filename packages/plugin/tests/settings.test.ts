import { describe, expect, it } from "vitest";
import { DEFAULT_BRIDGE_PORT, ensureBridgeToken } from "../src/bridge-server";
import {
  DEFAULT_ACCOUNTS,
  DEFAULT_AUTO_PUBLISH,
  DEFAULT_WORKSPACE,
  autoPublishPlatforms,
  bridgeListenLabel,
  formatDomainsSpec,
  loadBridgePort,
  loadWorkspace,
  parseDomainsSpec,
  readAutoPublish,
  sanitizeVaultDir,
  saveAccounts,
  saveAutoPublish,
  saveBridgePort,
  saveWorkspace,
} from "../src/settings";

describe("bridge listen address and preferred port", () => {
  it("shows the loopback URL and a stopped label", () => {
    expect(bridgeListenLabel(DEFAULT_BRIDGE_PORT)).toBe("http://127.0.0.1:27125");
    expect(bridgeListenLabel(null)).toBe("桥未启动");
    expect(bridgeListenLabel(0)).toBe("桥未启动");
  });

  it("defaults preferred port to 27125 and rejects out-of-range ports", async () => {
    let saved: unknown = {};
    const store = {
      async loadData() {
        return saved;
      },
      async saveData(data: unknown) {
        saved = data;
      },
    };
    expect(await loadBridgePort(store)).toBe(DEFAULT_BRIDGE_PORT);
    await saveBridgePort(store, 28100);
    expect(await loadBridgePort(store)).toBe(28100);
    await saveBridgePort(store, 80);
    expect(await loadBridgePort(store)).toBe(DEFAULT_BRIDGE_PORT);
  });
});

describe("account persistence", () => {
  it("starts empty and saves accounts beside bridgeToken", async () => {
    expect(DEFAULT_ACCOUNTS).toEqual({});
    let saved: unknown = { bridgeToken: "abc", kept: true };
    const store = {
      async loadData() {
        return saved;
      },
      async saveData(data: unknown) {
        saved = data;
      },
    };
    await saveAccounts(store, { x: "@demo_user", bilibili: "  ", csdn: "csdn_user" });
    expect(saved).toEqual({
      bridgeToken: "abc",
      kept: true,
      accounts: { x: "@demo_user", csdn: "csdn_user" },
    });
    expect(await ensureBridgeToken(store)).toBe("abc");
  });
});

describe("workspace and optional ingest settings", () => {
  it("defaults to direct publish without requiring ingest", async () => {
    expect(DEFAULT_WORKSPACE.enableIngest).toBe(false);
    expect(DEFAULT_WORKSPACE.requireIngest).toBe(false);
    expect(DEFAULT_WORKSPACE.outboxDir).toBe("raw/outbox");
    expect(sanitizeVaultDir("  /Outbox/Drafts/ ", "raw/outbox")).toBe("Outbox/Drafts");
    expect(sanitizeVaultDir("../escape", "raw/outbox")).toBe("raw/outbox");
  });

  it("persists custom outboxDir, ingest toggles, and custom domain list", async () => {
    let saved: unknown = {};
    const store = {
      async loadData() {
        return saved;
      },
      async saveData(data: unknown) {
        saved = data;
      },
    };
    const domains = parseDomainsSpec("ai:人工智能, dev:开发, inbox:收件箱");
    expect(domains).toEqual([
      { id: "ai", label: "人工智能" },
      { id: "dev", label: "开发" },
      { id: "inbox", label: "收件箱" },
    ]);
    expect(formatDomainsSpec(domains)).toBe("ai:人工智能, dev:开发, inbox:收件箱");

    await saveWorkspace(store, {
      outboxDir: "Outbox",
      enableIngest: true,
      requireIngest: true,
      rawSourcesDir: "Archive/Raw",
      wikiDir: "Archive/Wiki",
      domains,
    });
    const loaded = await loadWorkspace(store);
    expect(loaded).toEqual({
      outboxDir: "Outbox",
      enableIngest: true,
      requireIngest: true,
      rawSourcesDir: "Archive/Raw",
      wikiDir: "Archive/Wiki",
      domains,
    });
  });
});

describe("auto publish settings", () => {
  it("starts with everything off", () => {
    expect(DEFAULT_AUTO_PUBLISH).toEqual({
      enabled: false,
      platforms: {
        x: false,
        xiaohongshu: false,
        bilibili: false,
        csdn: false,
        zhihu: false,
        juejin: false,
        wechat: false,
        weibo: false,
        toutiao: false,
        jike: false,
      },
    });
    expect(readAutoPublish({})).toEqual(DEFAULT_AUTO_PUBLISH);
    expect(readAutoPublish({ autoPublish: { enabled: "yes", platforms: { x: 1 } } })).toEqual(DEFAULT_AUTO_PUBLISH);
    expect(autoPublishPlatforms(DEFAULT_AUTO_PUBLISH)).toEqual([]);
  });

  it("only publishes the platforms that are on, and nothing while the master switch is off", () => {
    const on = {
      enabled: true,
      platforms: { ...DEFAULT_AUTO_PUBLISH.platforms, x: true, xiaohongshu: true },
    };
    expect(autoPublishPlatforms(on)).toEqual(["x", "xiaohongshu"]);
    expect(autoPublishPlatforms({ ...on, enabled: false })).toEqual([]);
  });

  it("never treats CSDN/Zhihu/Juejin as auto-publish platforms, even when data.json says so", () => {
    const stored = readAutoPublish({
      autoPublish: {
        enabled: true,
        platforms: { x: true, xiaohongshu: true, bilibili: true, csdn: true, zhihu: true, juejin: true },
      },
    });
    expect(stored.platforms.csdn).toBe(false);
    expect(stored.platforms.zhihu).toBe(false);
    expect(stored.platforms.juejin).toBe(false);
    expect(autoPublishPlatforms(stored)).toEqual(["x", "xiaohongshu", "bilibili"]);
  });

  it("saves auto-publish beside the other data and forces fill-only platforms off", async () => {
    let saved: unknown = { bridgeToken: "abc", accounts: { x: "@demo_user" } };
    const store = {
      async loadData() {
        return saved;
      },
      async saveData(data: unknown) {
        saved = data;
      },
    };
    await saveAutoPublish(store, {
      enabled: true,
      platforms: { ...DEFAULT_AUTO_PUBLISH.platforms, x: true, csdn: true, zhihu: true, wechat: true },
    });
    expect(saved).toEqual({
      bridgeToken: "abc",
      accounts: { x: "@demo_user" },
      autoPublish: {
        enabled: true,
        platforms: { ...DEFAULT_AUTO_PUBLISH.platforms, x: true },
      },
    });
  });
});
