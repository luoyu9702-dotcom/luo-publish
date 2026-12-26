import { verify } from "node:crypto";
export type SubscriptionPlan = "monthly" | "yearly" | "lifetime";

export type SubscriptionFeature =
  | "pro-platforms"
  | "xhs-card-themes"
  | "wechat-themes"
  | "cloud-rules"
  | "publish-center";

export const ALL_PRO_FEATURES: readonly SubscriptionFeature[] = [
  "pro-platforms",
  "xhs-card-themes",
  "wechat-themes",
  "cloud-rules",
  "publish-center",
];

export type SubscriptionTicketPayload = {
  v: 2;
  product: "luo-publish";
  subId: string;
  plan: SubscriptionPlan;
  status: "active" | "trialing" | "past_due";
  periodEnd: string | null;
  ticketExp: string;
  seats: number;
  deviceHash: string;
  features: SubscriptionFeature[];
};

export type TicketVerification =
  | { status: "valid"; payload: SubscriptionTicketPayload }
  | {
      status: "invalid_format" | "invalid_signature" | "wrong_product" | "ticket_expired" | "subscription_expired" | "device_mismatch";
      reason: string;
    };

export type SignedRuleBundle = {
  version: string;
  updatedAt: string;
  platforms: Record<string, unknown>;
  signature: string;
};

/**
 * Default Ed25519 SPKI DER public key (Base64).
 * For self-hosting, generate your own Ed25519 key pair
 * and replace this constant with your generated public key.
 */
export const SUBSCRIPTION_PUBLIC_KEY_BASE64 =
  "MCowBQYDK2VwAyEAO2URh1H8U9wY0d0s5lZ1g1T5P2N8W9b6m4s0x3c9v2E=";

export const TICKET_PREFIX = "LPPRO2";

type VerifySignature = (algorithm:null, bytes:Uint8Array, spkiPem:string, signature:Uint8Array)=>boolean;
const verifier:unknown = verify satisfies VerifySignature;
function hasVerifier(value:unknown):value is VerifySignature {return typeof value==="function"}
function checkSignature(bytes:Uint8Array,base64Der:string,signature:Uint8Array): boolean{
  if(!hasVerifier(verifier)||!/^[A-Za-z0-9+/]+={0,2}$/.test(base64Der))return false;
  return verifier(null,bytes,"-----BEGIN PUBLIC KEY-----\n"+base64Der+"\n-----END PUBLIC KEY-----",signature);
}
function decodeUrl(value:string):Uint8Array {
  if(!/^[A-Za-z0-9_-]+$/.test(value))throw new Error("Invalid base64url");
  const binary=atob(value.replace(/-/g,"+").replace(/_/g,"/"));
  return Uint8Array.from(binary,c=>c.charCodeAt(0));
}

function isPlan(val: unknown): val is SubscriptionPlan {
  return val === "monthly" || val === "yearly" || val === "lifetime";
}

function isStatus(val: unknown): val is SubscriptionTicketPayload["status"] {
  return val === "active" || val === "trialing" || val === "past_due";
}

function isFeature(val: unknown): val is SubscriptionFeature {
  return typeof val === "string" && (ALL_PRO_FEATURES as readonly string[]).includes(val);
}

/**
 * Cryptographically verify a short-lived Ed25519 subscription ticket (`LPPRO2.<payload>.<sig>`).
 * Allows seamless 7-day offline operation while keeping subscription renewal server-authoritative.
 */
export function verifySubscriptionTicket(
  token: string,
  options: {
    expectedDeviceHash?: string;
    now?: Date;
    publicKeyBase64?: string;
  } = {},
): TicketVerification {
  const trimmed = token.trim();
  const parts = trimmed.split(".");
  if (parts.length !== 3 || parts[0] !== TICKET_PREFIX || !parts[1] || !parts[2]) {
    return { status: "invalid_format", reason: "订阅票据格式无效" };
  }
  let payloadBytes: Uint8Array;
  let signatureBytes: Uint8Array;
  let parsed: unknown;
  try {
    payloadBytes = decodeUrl(parts[1]);
    signatureBytes = decodeUrl(parts[2]);
    parsed = JSON.parse(new TextDecoder().decode(payloadBytes));
  } catch {
    return { status: "invalid_format", reason: "订阅票据解析失败" };
  }

  let verified = false;
  try {
    verified = checkSignature(payloadBytes, options.publicKeyBase64 ?? SUBSCRIPTION_PUBLIC_KEY_BASE64, signatureBytes);
  } catch {
    verified = false;
  }
  if (!verified) {
    return { status: "invalid_signature", reason: "订阅票据验签失败" };
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { status: "invalid_format", reason: "订阅票据内容无效" };
  }
  const rec = parsed as Record<string, unknown>;
  if (rec.v !== 2 || rec.product !== "luo-publish") {
    return { status: "wrong_product", reason: "非 稿舟 订阅票据" };
  }
  if (
    typeof rec.subId !== "string" ||
    !rec.subId ||
    !isPlan(rec.plan) ||
    !isStatus(rec.status) ||
    typeof rec.ticketExp !== "string" ||
    typeof rec.seats !== "number" ||
    typeof rec.deviceHash !== "string" ||
    !Array.isArray(rec.features)
  ) {
    return { status: "invalid_format", reason: "订阅票据缺少必要字段" };
  }

  const nowMs = (options.now ?? new Date()).getTime();
  const expMs = Date.parse(rec.ticketExp);
  if (Number.isNaN(expMs) || expMs <= nowMs) {
    return { status: "ticket_expired", reason: "离线宽限票据已过期，请联网刷新订阅状态" };
  }

  if (rec.periodEnd !== null) {
    if (typeof rec.periodEnd !== "string") {
      return { status: "invalid_format", reason: "订阅到期日无效" };
    }
    const endMs = Date.parse(rec.periodEnd);
    if (Number.isNaN(endMs) || endMs <= nowMs) {
      return { status: "subscription_expired", reason: "订阅周期已到期，请续费后刷新" };
    }
  }

  if (options.expectedDeviceHash && rec.deviceHash !== options.expectedDeviceHash) {
    return { status: "device_mismatch", reason: "订阅票据与当前设备不匹配，请重新激活" };
  }

  const payload: SubscriptionTicketPayload = {
    v: 2,
    product: "luo-publish",
    subId: rec.subId,
    plan: rec.plan,
    status: rec.status,
    periodEnd: rec.periodEnd,
    ticketExp: rec.ticketExp,
    seats: rec.seats,
    deviceHash: rec.deviceHash,
    features: rec.features.filter(isFeature),
  };
  return { status: "valid", payload };
}

/** Canonical byte representation signed by the cloud Worker for selector rule bundles. */
export function canonicalRulePayload(bundle: Pick<SignedRuleBundle, "version" | "updatedAt" | "platforms">): Uint8Array {
  return new TextEncoder().encode(
    JSON.stringify({
      version: bundle.version,
      updatedAt: bundle.updatedAt,
      platforms: bundle.platforms,
    }),
  );
}

/** Verify an Ed25519-signed cloud selector rule bundle before passing it to the extension. */
export function verifySignedRuleBundle(
  value: unknown,
  publicKeyBase64: string = SUBSCRIPTION_PUBLIC_KEY_BASE64,
): SignedRuleBundle | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const rec = value as Record<string, unknown>;
  if (
    typeof rec.version !== "string" ||
    typeof rec.updatedAt !== "string" ||
    !rec.platforms ||
    typeof rec.platforms !== "object" ||
    Array.isArray(rec.platforms) ||
    typeof rec.signature !== "string" ||
    !rec.signature
  ) {
    return null;
  }
  const bundle: SignedRuleBundle = {
    version: rec.version,
    updatedAt: rec.updatedAt,
    platforms: rec.platforms as Record<string, unknown>,
    signature: rec.signature,
  };
  try {
    const sig = decodeUrl(bundle.signature);
    if (!checkSignature(canonicalRulePayload(bundle),publicKeyBase64,sig)) return null;
    return bundle;
  } catch {
    return null;
  }
}
