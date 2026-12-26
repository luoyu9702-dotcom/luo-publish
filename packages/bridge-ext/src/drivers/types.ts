import type { FillPayload, FillResult } from "../fillers/types";
import type { PlatformSelectorRule } from "../rules/default-rules";

export type DriverFillOutcome = {
  platform: string;
  tabId?: number;
  engine?: "api" | "dom";
} & FillResult;

/**
 * Unified Dual-Engine PlatformDriver interface (inspired by Open-Core browser sync architectures).
 *
 * - Engine A (`saveDraftViaApi`, optional): Silent creator-center Web API draft save using
 *   existing browser session cookies (zero tab stealing).
 * - Engine B (`fillViaDom`): Opens or reuses the platform editor tab and fills title, body,
 *   rich HTML, and images via declarative, hot-updatable selector rules.
 */
export type PlatformDriver = {
  id: string;
  saveDraftViaApi?: (payload: FillPayload) => Promise<FillResult>;
  fillViaDom: (
    payload: FillPayload,
    reuseEditor: boolean,
    rule?: PlatformSelectorRule | null,
  ) => Promise<DriverFillOutcome>;
};
