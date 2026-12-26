import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { type BridgeHandle } from "../src/bridge-server";
import {startBridge,disk,drain,enqueue,loadQueue,saveQueue} from "./vault-queue-fixture";
import {queueFilePath,type QueueItem} from "../src/queue-store";

const dirs: string[] = [];
const handles: BridgeHandle[] = [];

afterEach(async () => {
  await Promise.all(handles.splice(0).map((handle) => handle.stop()));
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tempQueueFile(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "luo-queue-"));
  dirs.push(dir);
  return path.join(dir, "data", "push-queue.json");
}

const first: QueueItem = {
  platform: "csdn",
  title: "标题",
  markdown: "hello",
  images: [{ name: "a.png", mime: "image/png", data: "AAAA" }],
  enqueuedAt: "2026-10-23T00:00:00.000Z",
};
const second: QueueItem = {
  platform: "x",
  title: "t",
  markdown: "m",
  enqueuedAt: "2026-10-23T00:01:00.000Z",
};

describe("disk queue", () => {
  it("places the file under the plugin data directory", () => {
    expect(queueFilePath("/vault/.obsidian/plugins/luo-publish")).toBe(
      "/vault/.obsidian/plugins/luo-publish/data/push-queue.json",
    );
  });

  it("enqueues and reloads the same items from the file", async () => {
    const file = tempQueueFile();
    expect(await loadQueue(file)).toEqual([]);
    await enqueue(file, first);
    await enqueue(file, second);
    expect(await loadQueue(file)).toEqual([first, second]);
    await saveQueue(file, [second]);
    expect(await loadQueue(file)).toEqual([second]);
  });

  it("drains every item and leaves the file empty", async () => {
    const file = tempQueueFile();
    await enqueue(file, first);
    await enqueue(file, second);
    expect(await drain(file)).toEqual([first, second]);
    expect(await loadQueue(file)).toEqual([]);
    expect(await drain(file)).toEqual([]);
  });

  it("keeps slug and autoPublish and drops an item with a bad slug", async () => {
    const file = tempQueueFile();
    await enqueue(file, { ...first, slug: "demo", autoPublish: true });
    await enqueue(file, { ...second, slug: "demo" });
    expect(await loadQueue(file)).toEqual([
      { ...first, slug: "demo", autoPublish: true },
      { ...second, slug: "demo" },
    ]);

    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, `${JSON.stringify([{ ...second, slug: "../escape" }])}\n`, "utf8");
    expect(await loadQueue(file)).toEqual([]);
  });

  it("backs up a corrupt file and starts an empty queue", async () => {
    const file = tempQueueFile();
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, "{not json", "utf8");
    expect(await loadQueue(file)).toEqual([]);
    expect(readFileSync(`${file}.bak`, "utf8")).toBe("{not json");
    expect(await loadQueue(file)).toEqual([]);
    await enqueue(file, first);
    expect(await loadQueue(file)).toEqual([first]);
  });
});

describe("bridge queue file", () => {
  it("keeps a push after the server stops and a new process loads the same file", async () => {
    const file = tempQueueFile();
    const firstServer = await startBridge("secret-token", file);
    handles.push(firstServer);
    const pushed = await fetch(`http://127.0.0.1:${firstServer.port}/push`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-luo-token": "secret-token" },
      body: JSON.stringify({ platform: "bilibili", title: "标题", markdown: "hello" }),
    });
    expect(await pushed.json()).toEqual({ ok: true });
    await firstServer.stop();
    handles.pop();

    const stored = await loadQueue(file);
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({ platform: "bilibili", title: "标题", markdown: "hello" });
    expect(stored[0]?.enqueuedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);

    const secondServer = await startBridge("secret-token", file);
    handles.push(secondServer);
    const pending = await fetch(`http://127.0.0.1:${secondServer.port}/pending`, {
      headers: { "x-luo-token": "secret-token" },
    });
    const body = (await pending.json()) as { ok: boolean; items: QueueItem[] };
    expect(body.ok).toBe(true);
    expect(body.items).toEqual(stored);
    expect(await loadQueue(file)).toEqual([]);
  });
});

it("preserves every item across simultaneous requests and a reload",async()=>{
 const path=tempQueueFile(),queue=disk(path);
 await Promise.all(Array.from({length:10},(_,i)=>queue.enqueue({...first,slug:"note-"+i})));
 expect(await disk(path).load()).toHaveLength(10);
 const [batch]=await Promise.all([queue.drain(),queue.enqueue(second)]);
 expect(batch).toHaveLength(10);
 expect(await queue.load()).toEqual([second]);
});
