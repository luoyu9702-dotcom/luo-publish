import { DEFAULT_SELECTOR_RULES, type PlatformSelectorRule, type SelectorRuleBundle } from "./default-rules";

export const SELECTOR_RULES_KEY = "luoSelectorRules";

export function isSelectorRuleBundle(value: unknown): value is SelectorRuleBundle {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const rec = value as Record<string, unknown>;
  return (
    typeof rec.version === "string" &&
    typeof rec.updatedAt === "string" &&
    rec.platforms !== null &&
    typeof rec.platforms === "object" &&
    !Array.isArray(rec.platforms)
  );
}

/** Merge a hot-updated cloud rule over the bundled default for one platform. */
export function resolvePlatformRule(
  platform: string,
  bundle: SelectorRuleBundle | null | undefined,
): PlatformSelectorRule | null {
  const base = (DEFAULT_SELECTOR_RULES as Record<string, PlatformSelectorRule | undefined>)[platform];
  const override = bundle?.platforms?.[platform];
  if (!base && !override) return null;
  if (!override) return base ?? null;
  return {
    editorUrl: override.editorUrl || base?.editorUrl || "",
    urlPatterns: override.urlPatterns?.length ? override.urlPatterns : (base?.urlPatterns ?? []),
    titleSelectors: override.titleSelectors?.length ? override.titleSelectors : (base?.titleSelectors ?? []),
    bodySelectors: override.bodySelectors?.length ? override.bodySelectors : (base?.bodySelectors ?? []),
    missingReason: override.missingReason || base?.missingReason || `未找到 ${platform} 编辑区`,
    singleBox: override.singleBox ?? base?.singleBox,
  };
}

export async function loadCachedRules(): Promise<SelectorRuleBundle | null> {
  try {
    const stored = await chrome.storage.local.get(SELECTOR_RULES_KEY);
    const val = stored[SELECTOR_RULES_KEY];
    return isSelectorRuleBundle(val) ? val : null;
  } catch {
    return null;
  }
}

export async function saveCachedRules(bundle: SelectorRuleBundle): Promise<void> {
  await chrome.storage.local.set({ [SELECTOR_RULES_KEY]: bundle });
}
