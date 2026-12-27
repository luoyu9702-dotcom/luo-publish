export type PushImage = { name: string; mime: string; data: string };

export type FillPayload = {
  title: string;
  markdown: string;
  /** Optional pre-rendered inline-CSS HTML (used by WeChat / rich-text platforms). */
  html?: string;
  images?: PushImage[];
  persist?: boolean;
  summary?: string;
  cover?: PushImage;
};

export type FillResult = { ok: true; saved?: boolean } | { ok: false; reason: string };
