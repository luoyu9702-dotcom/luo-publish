import { describe, expect, it } from "vitest";
import type { Vault } from "obsidian";
import { findIngestedRawPath } from "../src/ingest-gate";
import { buildSourceSummary } from "../src/vault-io";

function fakeVault(initial: Record<string, string> = {}): Vault {
  const files = new Map<string, string>(Object.entries(initial));
  return {
    getAbstractFileByPath(filePath: string) {
      return files.has(filePath) ? { path: filePath } : null;
    },
    async read(file: { path: string }) {
      const text = files.get(file.path);
      if (text === undefined) throw new Error(`missing ${file.path}`);
      return text;
    },
  } as unknown as Vault;
}

describe("findIngestedRawPath", () => {
  it("returns null when the note has not been ingested", async () => {
    const vault = fakeVault({ "Notes/foo.md": "# 标题\n" });
    expect(await findIngestedRawPath(vault, "Notes/foo.md")).toBeNull();
    expect(await findIngestedRawPath(vault, "Notes\\foo.md")).toBeNull();
  });

  it("returns the raw path after the ingest layout is in the vault", async () => {
    const raw = "raw/sources/inbox/foo.md";
    const vault = fakeVault({
      "Notes/foo.md": "# 标题\n",
      [raw]: "# 标题\n",
      "wiki/sources/foo.md": buildSourceSummary({ title: "foo", rawPath: raw, ingested: "2026-10-24" }),
    });
    expect(await findIngestedRawPath(vault, "Notes/foo.md")).toBe(raw);
    expect(await findIngestedRawPath(vault, "Notes\\bar.md")).toBeNull();
  });

  it("finds a raw copy when the wiki stub is missing", async () => {
    const vault = fakeVault({ "raw/sources/quant/demo.md": "body" });
    expect(await findIngestedRawPath(vault, "demo.md")).toBe("raw/sources/quant/demo.md");
  });

  it("ignores a wiki stub whose raw file is missing or traverses outside raw/sources", async () => {
    const missingRaw = fakeVault({
      "wiki/sources/foo.md": buildSourceSummary({
        title: "foo",
        rawPath: "raw/sources/inbox/foo.md",
        ingested: "2026-10-24",
      }),
    });
    expect(await findIngestedRawPath(missingRaw, "Notes/foo.md")).toBeNull();

    const traversal = fakeVault({
      "raw/sources/../../secret.md": "x",
      "wiki/sources/foo.md": buildSourceSummary({
        title: "foo",
        rawPath: "raw/sources/../../secret.md",
        ingested: "2026-10-24",
      }),
    });
    expect(await findIngestedRawPath(traversal, "Notes/foo.md")).toBeNull();
  });
});
