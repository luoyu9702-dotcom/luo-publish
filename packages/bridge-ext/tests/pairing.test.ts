import { afterEach, describe, expect, it } from "vitest";
import { startBridge, type BridgeHandle } from "../../plugin/src/bridge-server";
import { BRIDGE_PROTOCOL_VERSION, discoverBridgePort, normalizeBridgeBase, requestPair, requestPending } from "../src/pairing";

const handles: BridgeHandle[] = [];

afterEach(async () => {
  await Promise.all(handles.splice(0).map((handle) => handle.stop()));
});

describe("normalizeBridgeBase", () => {
  it("accepts only http://127.0.0.1 with a port", () => {
    expect(normalizeBridgeBase("http://127.0.0.1:43123")).toBe("http://127.0.0.1:43123");
    expect(normalizeBridgeBase("127.0.0.1:43123")).toBe("http://127.0.0.1:43123");
    expect(normalizeBridgeBase("43123")).toBe("http://127.0.0.1:43123");
    expect(normalizeBridgeBase("http://localhost:43123")).toBeNull();
    expect(normalizeBridgeBase("https://127.0.0.1:43123")).toBeNull();
    expect(normalizeBridgeBase("http://127.0.0.1:43123/pair")).toBeNull();
    expect(normalizeBridgeBase("http://example.com:43123")).toBeNull();
  });
});

describe("bridge client", () => {
  it("pairs and pulls the pending queue", async () => {
    const handle = await startBridge("secret-token");
    handles.push(handle);
    const base = `http://127.0.0.1:${handle.port}`;

    expect(await requestPair(base, "")).toEqual({ ok: false, error: "missing token" });
    expect(await requestPair(base, "secret-token")).toEqual({
      ok: true,
      port: handle.port,
      protocolVersion: BRIDGE_PROTOCOL_VERSION,
    });

    const pushed = await fetch(`${base}/push`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-luo-token": "secret-token" },
      body: JSON.stringify({ platform: "x", title: "标题", markdown: "hello" }),
    });
    expect(await pushed.json()).toEqual({ ok: true });

    const pending = await requestPending(base, "secret-token");
    expect(pending.ok).toBe(true);
    if (pending.ok) {
      expect(pending.items).toHaveLength(1);
      expect(pending.items[0]).toMatchObject({ platform: "x", title: "标题", markdown: "hello" });
      expect(pending.items[0]).toHaveProperty("enqueuedAt");
    }
    expect(await requestPending(base, "secret-token")).toEqual({ ok: true, items: [] });
  });

  it("discovers a moved bridge port by matching the pairing token and rejects protocol mismatch", async () => {
    const first = await startBridge("other-vault-token");
    handles.push(first);
    const second = await startBridge("my-vault-token", undefined, { preferredPort: first.port });
    handles.push(second);

    const found = await discoverBridgePort("my-vault-token", first.port, 5);
    expect(found).toEqual({
      ok: true,
      port: second.port,
      protocolVersion: BRIDGE_PROTOCOL_VERSION,
    });

    // Simulate a future incompatible plugin bridge version
    const http = await import("node:http");
    const fakeServer = http.createServer((_req, res) => {
      res.writeHead(200, {
        "Content-Type": "application/json",
        "X-Luo-Protocol": "99",
      });
      res.end(JSON.stringify({ ok: true, port: 1, protocolVersion: 99 }));
    });
    await new Promise<void>((resolve) => fakeServer.listen(0, "127.0.0.1", () => resolve()));
    const addr = fakeServer.address();
    const fakePort = typeof addr === "object" && addr ? addr.port : 0;
    try {
      const res = await requestPair(`http://127.0.0.1:${fakePort}`, "any");
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.error).toContain("协议版本不匹配");
    } finally {
      fakeServer.close();
    }
  });
});

it("rediscovers two real local bridges after reversing startup order", async () => {
  // Keep both bridges in a test window below Windows dynamic port exclusions.
  const first = await startBridge("alpha-vault", undefined, { preferredPort: 34150 });
  handles.push(first);
  const base = first.port;
  const second = await startBridge("beta-vault", undefined, { preferredPort: base });
  handles.push(second);
  expect(await discoverBridgePort("beta-vault", base, 10)).toMatchObject({ ok: true, port: second.port });
  await Promise.all(handles.splice(0).map(h => h.stop()));
  const beta = await startBridge("beta-vault", undefined, { preferredPort: base });
  handles.push(beta);
  const alpha = await startBridge("alpha-vault", undefined, { preferredPort: base });
  handles.push(alpha);
  expect(beta.port).toBe(base);
  expect(alpha.port).not.toBe(base);
  expect(await discoverBridgePort("alpha-vault", base, 10)).toMatchObject({ ok: true, port: alpha.port });
  expect(await discoverBridgePort("beta-vault", base, 10)).toMatchObject({ ok: true, port: beta.port });
});
