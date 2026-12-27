import type { DataAdapter } from "obsidian";
import type { PushImage } from "./images";
import { ALL_PLATFORMS, type Platform } from "./platforms";

export type QueueItem = {
  platform: Platform;
  title: string;
  markdown: string;
  html?: string;
  images?: PushImage[];
  persist?: boolean;
  summary?: string;
  cover?: PushImage;
  slug?: string;
  autoPublish?: boolean;
  enqueuedAt: string;
};

/** Plugin-private queue. The extension never reads this file. */
export function queueFilePath(pluginDir: string): string {
  return pluginDir.replace(/\\/g,"/").replace(/\/+$/,"")+"/data/push-queue.json";
}

function isPlatform(value: unknown): value is Platform {
  return typeof value === "string" && (ALL_PLATFORMS as readonly string[]).includes(value);
}

function isSlug(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.trim().length > 0 &&
    !value.includes("/") &&
    !value.includes("\\") &&
    value !== "." &&
    value !== ".."
  );
}

function isPushImage(value: unknown): value is PushImage {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return typeof record.name === "string" && typeof record.mime === "string" && typeof record.data === "string";
}

function parseItem(value: unknown): QueueItem | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (!isPlatform(record.platform)) return null;
  if (typeof record.title !== "string" || typeof record.markdown !== "string") return null;
  if (typeof record.enqueuedAt !== "string" || record.enqueuedAt.length === 0) return null;
  const item: QueueItem = {
    platform: record.platform,
    title: record.title,
    markdown: record.markdown,
    enqueuedAt: record.enqueuedAt,
  };
  if (record.html !== undefined) {
    if (typeof record.html !== "string") return null;
    item.html = record.html;
  }
  if (record.images !== undefined) {
    if (!Array.isArray(record.images) || !record.images.every(isPushImage)) return null;
    item.images = record.images;
  }
  if (record.persist !== undefined) {
    if (typeof record.persist !== "boolean" || (record.persist && record.autoPublish)) return null;
    item.persist = record.persist;
  }
  if (record.summary !== undefined) {
    if (record.platform !== "wechat" || typeof record.summary !== "string" || record.summary.length > 120) return null;
    item.summary = record.summary;
  }
  if (record.cover !== undefined) {
    if (record.platform !== "wechat" || !isPushImage(record.cover)) return null;
    item.cover = record.cover;
  }
  if (record.slug !== undefined) {
    if (!isSlug(record.slug)) return null;
    item.slug = record.slug.trim();
  }
  if (record.autoPublish !== undefined) {
    if (typeof record.autoPublish !== "boolean") return null;
    item.autoPublish = record.autoPublish;
  }
  return item;
}

export class DuplicateDraftError extends Error {}

export type QueueStorage = Pick<DataAdapter,"exists"|"read"|"write"|"mkdir"|"process">;

/** Serialize competing pushes and pulls so that a drain cannot lose a concurrent push. */
export class DraftQueue {
  private tail:Promise<void> = Promise.resolve();
  private memory:QueueItem[] = [];
  constructor(private readonly storage?:QueueStorage, private readonly file = "push-queue.json") {}

  private transaction<T>(run:()=>Promise<T>):Promise<T>{
    const next=this.tail.then(run);
    this.tail=next.then(()=>undefined,()=>undefined);
    return next;
  }

  private async read():Promise<QueueItem[]> {
    const store=this.storage;
    if (!store) return this.memory.slice();
    if (!await store.exists(this.file)) return [];
    const raw=await store.read(this.file);
    if (!raw.trim()) return [];
    try{
      const parsed:unknown=JSON.parse(raw);
      if(Array.isArray(parsed)){
        const items=parsed.map((entry:unknown)=>parseItem(entry));
        if(items.every((item):item is QueueItem=>item!==null)) return items;
      }
    }catch{/* Keep an invalid queue for recovery before clearing it. */}
    await store.write(this.file+".bak",raw);
    await this.write([]);
    return [];
  }

  private async write(items:QueueItem[]){
    const store=this.storage;
    if(!store){this.memory=items.slice();return;}
    const folder=this.file.slice(0,Math.max(0,this.file.lastIndexOf("/")));
    if(folder && !await store.exists(folder))await store.mkdir(folder);
    const data=JSON.stringify(items,null,2)+"\n";
    if(await store.exists(this.file))await store.process(this.file,()=>data);
    else await store.write(this.file,data);
  }
  load(){return this.transaction(()=>this.read())}
  save(items:QueueItem[]){return this.transaction(()=>this.write(items))}
  enqueue(item:QueueItem){
    return this.transaction(async()=>{
      const items=await this.read();
      if(item.slug && items.some(q=>q.slug===item.slug && q.platform===item.platform))
        throw new DuplicateDraftError("该平台的草稿已在队列中，请等待浏览器拉取");
      items.push(item);
      await this.write(items);
    });
  }
  drain(){
    return this.transaction(async()=>{
      const items=await this.read();
      if(items.length)await this.write([]);
      return items;
    });
  }
}
