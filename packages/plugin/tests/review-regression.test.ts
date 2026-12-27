import { describe, expect, it, vi } from "vitest";
import { titleCover } from "../src/draft-tools";
import { validatePush } from "../src/bridge-server";

describe("desktop review regressions", () => {
  it("draws the cover off-screen in the current view's document using an Obsidian helper", () => {
    const ctx = {
      beginPath: vi.fn(), lineTo: vi.fn(), closePath: vi.fn(), fill: vi.fn(), fillRect: vi.fn(),
      fillText: vi.fn(), measureText: (s: string) => ({ width: s.length * 48 }),
    };
    const canvas = {
      width: 0, height: 0, getContext: vi.fn(() => ctx),
      toDataURL: vi.fn(() => "data:image/jpeg;base64,YQ=="),
    };
    const create = vi.fn(() => canvas);
    const doc = { adoptNode: vi.fn((element: unknown) => element) };
    vi.stubGlobal("createEl", create);
    try {
      const cover = titleCover(doc as unknown as Document, "Weekly notes");
      expect(create).toHaveBeenCalledWith("canvas");
      expect(doc.adoptNode).toHaveBeenCalledWith(canvas);
      expect(canvas).toMatchObject({ width: 1410, height: 600 });
      expect(canvas.toDataURL).toHaveBeenCalledWith("image/jpeg", 0.94);
      expect(cover).toEqual({ mime: "image/jpeg", name: "gaozhou-cover.jpg", data: "YQ==" });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("keeps the bridge's runtime validation of every image", () => {
    const gate = { tokenHeader: "test", expectedToken: "test" };
    const img = { name: "one.png", mime: "image/png", data: "YQ==" };
    const body = { platform: "weibo", title: "Test", markdown: "test", images: [img] };
    expect(validatePush({ ...gate, body })).toMatchObject({ ok: true, item: { images: [img] } });
    const invalid = { ...body, images: [img, { ...img, data: 123 }] };
    expect(validatePush({ ...gate, body: invalid }).ok).toBe(false);
  });
});
