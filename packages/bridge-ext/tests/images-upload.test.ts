import { describe, expect, it, vi } from "vitest";
import { applyImageUpload } from "../src/fillers/images";
import type { PushImage } from "../src/fillers/types";

const images: PushImage[] = [
  { name: "a.png", mime: "image/png", data: btoa("hello") },
  { name: "b.png", mime: "image/png", data: btoa("world") },
];

type FakeInput = {
  tagName: string;
  type: string;
  files: unknown;
  events: string[];
  dispatchEvent(event: { type: string }): boolean;
};

function fakeRoot(found: Record<string, FakeInput | null>) {
  return {
    querySelector(selector: string) {
      if (selector.includes("publish") || selector.includes("发布")) return null;
      return found[selector] ?? null;
    },
  } as unknown as ParentNode;
}

function fakeInput(): FakeInput {
  return {
    tagName: "INPUT",
    type: "file",
    files: null,
    events: [],
    dispatchEvent(event: { type: string }) {
      this.events.push(event.type);
      return true;
    },
  };
}

describe("image upload", () => {
  it("assigns nothing and fires no event when there are no images", () => {
    const input = fakeInput();
    const root = fakeRoot({ 'input[type="file"]': input });
    expect(applyImageUpload([], root)).toEqual({ ok: true });
    expect(input.files).toBeNull();
    expect(input.events).toEqual([]);
  });

  it("returns a reason when the page has no file input", () => {
    const result = applyImageUpload(images, fakeRoot({}));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toMatch(/未找到/);
  });

  it("writes the images into the file input and fires change", () => {
    const input = fakeInput();
    const root = fakeRoot({ 'input[type="file"][accept*="image"]': null, 'input[type="file"]': input });
    expect(applyImageUpload(images, root)).toEqual({ ok: true });
    const files = input.files as File[];
    expect(files).toHaveLength(2);
    expect(files.map((file) => file.name)).toEqual(["a.png", "b.png"]);
    expect(files.map((file) => file.type)).toEqual(["image/png", "image/png"]);
    expect(input.events).toEqual(["change"]);
  });

  it("prefers a real DataTransfer when the page has one", () => {
    const input = fakeInput();
    const added: string[] = [];
    const original = (globalThis as { DataTransfer?: unknown }).DataTransfer;
    (globalThis as { DataTransfer?: unknown }).DataTransfer = class {
      items = { add: (file: File) => added.push(file.name) };
      get files() {
        return { length: added.length };
      }
    };
    try {
      const root = fakeRoot({ 'input[type="file"]': input });
      expect(applyImageUpload(images, root)).toEqual({ ok: true });
      expect(added).toEqual(["a.png", "b.png"]);
      expect((input.files as { length: number }).length).toBe(2);
      expect(input.events).toEqual(["change"]);
    } finally {
      if (original === undefined) delete (globalThis as { DataTransfer?: unknown }).DataTransfer;
      else (globalThis as { DataTransfer?: unknown }).DataTransfer = original;
    }
  });
});

it("can upload after Chrome serializes the injected function", () => {
  const isolated = Function("return (" + applyImageUpload.toString() + ")")();
  const input = fakeInput();
  expect(isolated(images, fakeRoot({ 'input[type="file"]': input }))).toEqual({ ok: true });
});

it("uses the XHS image input even when video and offscreen tabs precede it", () => {
  const image = { ...fakeInput(), multiple: true, accept: ".jpg,.jpeg,.png,.webp" };
  const video = { ...fakeInput(), accept: ".mp4" };
  const root = {
    querySelectorAll: (selector: string) => selector.includes("creator-tab")
      ? [-9700, 400].map(right => ({
          textContent: "上传图文", getBoundingClientRect: () => ({ width: 80, right }), matches: () => right > 0,
        }))
      : [video, image],
  };
  vi.stubGlobal("location", { hostname: "creator.xiaohongshu.com" });
  try {
    expect(applyImageUpload(images, root as unknown as ParentNode)).toEqual({ ok: true });
    expect(image.events).toEqual(["change"]);
    expect(video.events).toEqual([]);
  } finally {
    vi.unstubAllGlobals();
  }
});

describe("multi-image composer selection", () => {
  it.each([
    ["web.okjike.com", ".mantine-Dropzone-root"],
    ["x.com", "[role=dialog]"],
    ["weibo.com", ".woo-modal-main .wbpro-layer"],
  ])("chooses only the active composer on %s and waits for previews", async (host, selector) => {
    vi.useFakeTimers();
    vi.stubGlobal("location", {hostname:host});
    const wrong = { ...fakeInput(), multiple:false, accept:"image/*" };
    const right = { ...fakeInput(), multiple:true, accept:"image/png,image/jpeg,video/mp4" };
    const scope = {
      querySelector: () => null,
      querySelectorAll: (sel:string) => sel.includes("input") ? [right] :
        sel.includes("img") && right.events.length ? [1,2].map(i=>({src:"blob:"+i,complete:true,naturalWidth:100,getBoundingClientRect:()=>({width:80,height:80})})) : [],
    };
    const root = {querySelector: (s:string)=> s===selector ? scope : wrong,querySelectorAll:()=>[wrong,right]};
    try {
      const isolated = Function("return (" + applyImageUpload.toString() + ")")();
      const pending = isolated(images, root);
      await vi.runAllTimersAsync();
      expect(await pending).toEqual({ok:true});
      expect(wrong.events).toHaveLength(0);
      expect(right.events).toEqual(["change"]);
    } finally { vi.useRealTimers();vi.unstubAllGlobals(); }
  });
});

describe("X attachment readback", () => {
  it.each([
    { host: "x.com", loaded: 2, ok: true },
    { host: "twitter.com", loaded: 2, ok: true },
    { host: "x.com", loaded: 1, ok: false },
    { host: "x.com", loaded: 0, ok: false },
  ])("counts $loaded loaded images on $host without background mirrors", async ({host, loaded, ok}) => {
    vi.useFakeTimers();
    vi.stubGlobal("location", { hostname: host });
    const input = { ...fakeInput(), multiple: true, accept: "image/png,image/jpeg" };
    const preview = (tagName: string, complete = true, hidden = false) => ({
      tagName, complete, hidden, naturalWidth: complete ? 1080 : 0,
      getBoundingClientRect: () => ({width: 252, height: 290}),
    });
    const actual = [0, 1].map(i => preview("IMG", i < loaded));
    const scope = {
      querySelectorAll: (selector: string) => {
        if (selector.includes("input")) return [input];
        const nodes = selector.includes('[data-testid="attachments"]') ? [] : [preview("IMG")]; // avatar
        if (!input.events.length) return nodes;
        if (selector.includes("background-image")) nodes.push(preview("DIV"), preview("DIV"));
        return nodes.concat(actual, preview("IMG", true, true));
      },
    };
    try {
      const isolated = Function("return (" + applyImageUpload.toString() + ")")();
      const pending = isolated(images, { querySelector: () => scope });
      await vi.runAllTimersAsync();
      const result = await pending;
      expect(result.ok).toBe(ok);
      if (!ok) expect(result.reason).toContain(loaded + "/2");
      expect(input.events).toEqual(["change"]);
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });
});
