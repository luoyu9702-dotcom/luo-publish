import {requestPair,requestPending,requestReport} from "../../bridge-ext/src/pairing";
import {ensureBridgeToken} from "../src/bridge-server";
import {applyFillReport,readStatus} from "../src/status";
import {loadAutoPublish} from "../src/settings";
import {resolveAccessFromData,startOptInTrial} from "../src/subscription/client";
import {ALL_PLATFORMS,FREE_PLATFORMS,PRO_PLATFORMS} from "../src/platforms";
import { mkdtempSync, rmSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { afterEach, describe, expect, it } from "vitest";
import type { Plugin, TFile, Vault } from "obsidian";
import { testNotices } from "obsidian";
import { type BridgeHandle } from "../src/bridge-server";
import { DISTRIBUTE_COMMAND_ID, DISTRIBUTE_COMMAND_NAME, registerDistributeCommand } from "../src/commands";
import { PLATFORMS, writeOutbox } from "../src/outbox";
import {loadQueue,startBridge} from "./vault-queue-fixture";
import { buildSourceSummary } from "../src/vault-io";

const handles: BridgeHandle[] = [];
const roots: string[] = [];

afterEach(async () => {
  testNotices.splice(0, testNotices.length);
  await Promise.all(handles.splice(0).map((handle) => handle.stop()));
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

type Stored = { kind: "file"; text?: string } | { kind: "folder" };

function fakeVault(root: string, initial: Record<string, Stored> = {}) {
  const files = new Map<string, Stored>(Object.entries(initial));
  const vault = {
    adapter: { getBasePath: () => root },
    getAbstractFileByPath(filePath: string) {
      const hit = files.get(filePath);
      return hit ? { path: filePath, kind: hit.kind } : null;
    },
    async createFolder(filePath: string) {
      if (files.has(filePath)) throw new Error(`exists ${filePath}`);
      const parent = filePath.includes("/") ? filePath.slice(0, filePath.lastIndexOf("/")) : "";
      if (parent && !files.has(parent)) throw new Error(`missing parent ${parent}`);
      files.set(filePath, { kind: "folder" });
      return { path: filePath };
    },
    async create(filePath: string, data: string) {
      if (files.has(filePath)) throw new Error(`exists ${filePath}`);
      const parent = filePath.includes("/") ? filePath.slice(0, filePath.lastIndexOf("/")) : "";
      if (parent && !files.has(parent)) throw new Error(`missing parent ${parent}`);
      files.set(filePath, { kind: "file", text: data });
      return { path: filePath };
    },
    async read(file: { path: string }) {
      const hit = files.get(file.path);
      if (!hit || hit.kind !== "file" || hit.text === undefined) throw new Error(`no text ${file.path}`);
      return hit.text;
    },
    async modify(file: { path: string }, data: string) {
      const hit = files.get(file.path);
      if (!hit || hit.kind !== "file") throw new Error(`no text ${file.path}`);
      files.set(file.path, { kind: "file", text: data });
    },
  };
  return { files, vault: vault as unknown as Vault };
}

function tempRoot(): string {
  const root = mkdtempSync(path.join(tmpdir(), "luo-distribute-"));
  roots.push(root);
  return root;
}

function activeNote(text: string) {
  const file = { path: "Notes/foo.md", basename: "foo", extension: "md" } as TFile;
  return { file, stored: { "Notes/foo.md": { kind: "file" as const, text } } };
}

function harness(vault: Vault, file: TFile | null, data: Record<string, unknown> = {}) {
  const commands: { id: string; name: string; callback: () => Promise<void> | void }[] = [];
  const plugin = {
    app: {
      vault,
      workspace: { getActiveFile: () => file },
    },
    async loadData() {
      return data;
    },
    addCommand(command: { id: string; name: string; callback: () => Promise<void> | void }) {
      commands.push(command);
    },
  };
  return { commands, plugin: plugin as unknown as Plugin };
}

function ingestedStored(): Record<string, Stored> {
  return {
    "raw/sources/inbox/foo.md": { kind: "file", text: "# 标题\n\nhello\n" },
    "wiki/sources/foo.md": {
      kind: "file",
      text: buildSourceSummary({ title: "foo", rawPath: "raw/sources/inbox/foo.md", ingested: "2026-10-24" }),
    },
  };
}

function ingestLayout(_root: string, files: Map<string, Stored>): void {
  for (const [k, v] of Object.entries(ingestedStored())) files.set(k, v);
}


describe("一键分发", () => {
  it("registers one-click-distribute as 一键分发", () => {
    const root = tempRoot();
    const { vault } = fakeVault(root);
    const { commands, plugin } = harness(vault, null);
    registerDistributeCommand(plugin, async () => null);
    expect(commands.map((command) => command.id)).toEqual([DISTRIBUTE_COMMAND_ID]);
    expect(commands.map((command) => command.name)).toEqual([DISTRIBUTE_COMMAND_NAME]);
    expect(DISTRIBUTE_COMMAND_ID).toBe("one-click-distribute");
    expect(DISTRIBUTE_COMMAND_NAME).toBe("一键分发");
  });

  it("distributes any note directly by default without requiring ingest, and respects optional requireIngest", async () => {
    const root = tempRoot();
    const queuePath = path.join(root, "plugin", "data", "push-queue.json");
    const handle = await startBridge("secret-token", queuePath);
    handles.push(handle);

    // 1. When strict ingest mode is enabled, an un-ingested note is blocked.
    const strict = fakeVault(root, activeNote("# 标题\n\nhello\n").stored);
    const strictHarness = harness(strict.vault, activeNote("# 标题\n\nhello\n").file, {
      workspace: { enableIngest: true, requireIngest: true },
    });
    registerDistributeCommand(strictHarness.plugin, async () => ({ port: handle.port, token: "secret-token" }));
    await strictHarness.commands[0]?.callback();
    expect(testNotices).toEqual(["请先入库当前笔记"]);
    expect(strict.files.has("raw/outbox/foo/status.json")).toBe(false);
    expect((await loadQueue(queuePath))).toEqual([]);

    // 2. Default store configuration: un-ingested note distributes out of the box!
    testNotices.splice(0);
    const direct = fakeVault(root, activeNote("# 标题\n\nhello\n").stored);
    const directHarness = harness(direct.vault, activeNote("# 标题\n\nhello\n").file);
    registerDistributeCommand(directHarness.plugin, async () => ({ port: handle.port, token: "secret-token" }));
    await directHarness.commands[0]?.callback();
    expect(direct.files.has("raw/outbox/foo/status.json")).toBe(true);
    expect((await loadQueue(queuePath))).toHaveLength(PLATFORMS.length);
  });

  it("creates a missing outbox, enqueues four platforms on 127.0.0.1, and marks them queued", async () => {
    const root = tempRoot();
    const queuePath = path.join(root, "plugin", "data", "push-queue.json");
    const handle = await startBridge("secret-token", queuePath);
    handles.push(handle);
    const { file, stored } = activeNote("# 标题\n\nhello\n");
    const { files, vault } = fakeVault(root, stored);
    ingestLayout(root, files);
    const { commands, plugin } = harness(vault, file);
    registerDistributeCommand(plugin, async () => ({ port: handle.port, token: "secret-token" }));

    await commands[0]?.callback();

    expect(testNotices).toEqual([
      "已加入浏览器队列 foo（X、小红书、B站专栏、CSDN、知乎、掘金）。在扩展中点「拉取并填入」。",
      "B站专栏：正文不足 200 字，平台可能拒收（需满 200 字或 3 张图），请补充后再发",
    ]);
    const status = files.get("raw/outbox/foo/status.json");
    expect(status?.kind).toBe("file");
    if (status?.kind === "file") {
      expect(JSON.parse(status.text ?? "")).toEqual({
        x: "queued",
        xiaohongshu: "queued",
        bilibili: "queued",
        csdn: "queued",
        zhihu: "queued",
        juejin: "queued",
        source: "Notes/foo.md",
      });
    }
    const storedQueue = (await loadQueue(queuePath));
    expect(storedQueue.map((item) => item.platform)).toEqual([...PLATFORMS]);
    expect(storedQueue.every((item) => item.title === "标题")).toBe(true);

    const res = await fetch(`http://127.0.0.1:${handle.port}/pending`, {
      headers: { "x-luo-token": "secret-token" },
    });
    const body = (await res.json()) as { ok: boolean; items: Array<{ platform: string }> };
    expect(body.ok).toBe(true);
    expect(body.items.map((item) => item.platform)).toEqual([...PLATFORMS]);
    expect((await loadQueue(queuePath))).toEqual([]);
  });

  it("reuses an existing outbox instead of overwriting the drafts", async () => {
    const root = tempRoot();
    const queuePath = path.join(root, "plugin", "data", "push-queue.json");
    const handle = await startBridge("secret-token", queuePath);
    handles.push(handle);
    const { file, stored } = activeNote("# 新标题\n\nnew-body\n");
    const { files, vault } = fakeVault(root, stored);
    ingestLayout(root, files);
    await writeOutbox(vault, "foo", "original-body", "旧标题");
    const { commands, plugin } = harness(vault, file);
    registerDistributeCommand(plugin, async () => ({ port: handle.port, token: "secret-token" }));

    await commands[0]?.callback();

    const draft = files.get("raw/outbox/foo/x.md");
    expect(draft?.kind).toBe("file");
    if (draft?.kind === "file") {
      expect(draft.text).toContain("original-body");
      expect(draft.text).not.toContain("new-body");
    }
    const status = files.get("raw/outbox/foo/status.json");
    if (status?.kind === "file") {
      expect(JSON.parse(status.text ?? "").x).toBe("queued");
    }
    expect((await loadQueue(queuePath)).map((item) => item.title)).toEqual(["旧标题", "旧标题", "旧标题", "旧标题", "旧标题", "旧标题"]);
  });
});

it("adds missing trial platforms without overwriting earlier drafts", async () => {
  const root = tempRoot();
  const { file, stored } = activeNote("new body");
  const { vault, files } = fakeVault(root, { ...stored, ...ingestedStored() });
  const handle = await startBridge("secret-token", path.join(root, "queue.json"));
  handles.push(handle);
  const { dir } = await writeOutbox(vault, "foo", "original-body", "标题", file.path, {}, undefined, ["x"]);
  const { commands, plugin } = harness(vault, file, { subscription: { trialStartedAt: new Date().toISOString() } });
  registerDistributeCommand(plugin, async () => ({ port: handle.port, token: "secret-token" }));
  await commands[0].callback();
  expect(files.get(dir + "/x.md")).toMatchObject({ text: expect.stringContaining("original-body") });
  for (const p of [...PLATFORMS, "wechat", "weibo", "toutiao", "jike"]) {
    expect(files.has(dir + "/" + p + ".md"), p).toBe(true);
  }
});

it("continues after a platform draft cannot be created", async () => {
  const root = tempRoot();
  const { file, stored } = activeNote("content");
  const { vault } = fakeVault(root, stored);
  const create = vault.create.bind(vault);
  vault.create = async (path, data) => {
    if (path.endsWith("/xiaohongshu.md")) throw new Error("read only");
    return create(path, data);
  };
  const queue = path.join(root, "queue.json");
  const handle = await startBridge("secret-token", queue);
  handles.push(handle);
  const { commands, plugin } = harness(vault, file);
  registerDistributeCommand(plugin, async () => ({ port: handle.port, token: "secret-token" }));
  await commands[0].callback();
  expect((await loadQueue(queue)).map(i => i.platform)).toEqual(PLATFORMS.filter(p => p !== "xiaohongshu"));
  expect(testNotices.join(" ")).toContain("read only");
});

describe("release: isolated install and extension loopback", () => {
  it("starts free, pairs, fills six then four, and does not dispatch already filled drafts", async () => {
    let data: any = {};
    const local = {loadData:async()=>data,saveData:async (next:any)=>{data=next;}};
    expect((await loadAutoPublish(local)).enabled).toBe(false);
    expect(resolveAccessFromData(data).tier).toBe("free");
    const token=await ensureBridgeToken(local);
    expect(await ensureBridgeToken(local)).toBe(token);
    const root=tempRoot();
    const {file,stored}=activeNote("# 测试标题\n\n> [!TIP] 提示\n> 测试内容\n\n## 示例\n\n- 测试段落\n\n#工具");
    const {vault}=fakeVault(root,stored);
    const handle=await startBridge(token,path.join(root,"queue.json"),{
      onReport:async report=>{await applyFillReport(vault,report);},
    });
    handles.push(handle);
    const base="http://127.0.0.1:"+handle.port;
    expect((await requestPair(base,"wrong")).ok).toBe(false);
    expect((await requestPair(base,token)).ok).toBe(true);
    const dispatch=async (expected:readonly string[])=>{
      const {commands,plugin}=harness(vault,file,data);
      registerDistributeCommand(plugin,async()=>({token,port:handle.port}));
      await commands[0]!.callback();
      await commands[0]!.callback();
      const pending=await requestPending(base,token);
      if(!pending.ok) throw Error(pending.error);
      expect(pending.items.map(i=>i.platform)).toEqual([...expected]);
      for(const item of pending.items){
        expect(item.autoPublish).not.toBe(true);
        expect(item.markdown).toContain("测试内容");
        expect(await requestReport(base,token,{platform:item.platform,slug:"foo",stage:"fill",ok:true})).toMatchObject({ok:true});
      }
      expect(await requestPending(base,token)).toEqual({ok:true,items:[]});
    };
    await dispatch(FREE_PLATFORMS);
    expect((await startOptInTrial(local)).started).toBe(true);
    expect(await ensureBridgeToken(local)).toBe(token);
    await dispatch(PRO_PLATFORMS);
    expect(await readStatus(vault,"foo")).toEqual(Object.fromEntries(ALL_PLATFORMS.map(id=>[id,"filled"])));
    await dispatch([]);
  });
  it("runs a fresh ten-platform batch, returns individual failure reasons and recovers", async () => {
    const root=tempRoot();
    const {file,stored}=activeNote("# 示例笔记\n\n**正文**\n\n## 标题\n\n" + "中文长文。".repeat(1500));
    const {vault}=fakeVault(root,stored);
    const h=await startBridge("release-test",path.join(root,"queue.json"),{onReport:async r=>{await applyFillReport(vault,r);}});
    handles.push(h);
    const {commands,plugin}=harness(vault,file,{subscription:{trialStartedAt:new Date().toISOString()}});
    registerDistributeCommand(plugin,async()=>({token:"release-test",port:h.port}));
    await commands[0]!.callback();
    const url="http://127.0.0.1:"+h.port;
    const pending=await requestPending(url,"release-test");
    if(!pending.ok) throw Error(pending.error);
    expect(pending.items.map(i=>i.platform)).toEqual([...ALL_PLATFORMS]);
    for(const item of pending.items){
      expect(item.autoPublish).not.toBe(true);
      const reason=item.platform==="zhihu"?"请先登录知乎":item.platform==="x"?"图片读回异常，勿重复分发":"";
      expect((await requestReport(url,"release-test",{platform:item.platform,slug:"foo",stage:"fill",ok:!reason,reason})).ok).toBe(true);
    }
    expect(await readStatus(vault,"foo")).toMatchObject({zhihu:"login_required",x:"needs_review",jike:"filled"});
    await commands[0]!.callback();
    expect(await requestPending(url,"release-test")).toMatchObject({items:[{platform:"zhihu"}]});
    await requestReport(url,"release-test",{platform:"zhihu",slug:"foo",stage:"fill",ok:true});
    expect(await readStatus(vault,"foo")).toMatchObject({zhihu:"filled",x:"needs_review"});
  });
});
