if (typeof self==="undefined") Object.defineProperty(globalThis,"self",{value:globalThis,configurable:true});
/** Runtime stand-in so Vitest can load modules that reference Obsidian classes. */
export const testNotices: string[] = [];

export class Notice {
  constructor(
    public message: string,
    public timeout?: number,
  ) {
    testNotices.push(message);
  }
}

export function normalizePath(rawPath: string): string {
  const cleaned = rawPath
    .replace(/[\\\u00A0\u202F]+/g, (m) => (m.includes("\\") ? "/" : " "))
    .replace(/\/+/g, "/")
    .replace(/^\/+|\/+$/g, "");
  return cleaned || "/";
}

export type RequestUrlParam = {
  url: string;
  method?: string;
  contentType?: string;
  headers?: Record<string, string>;
  body?: string | ArrayBuffer;
  throw?: boolean;
};

export type RequestUrlResponse = {
  status: number;
  headers: Record<string, string>;
  arrayBuffer: ArrayBuffer;
  json: unknown;
  text: string;
};

export async function requestUrl(input: RequestUrlParam | string): Promise<RequestUrlResponse> {
  const param: RequestUrlParam = typeof input === "string" ? { url: input } : input;
  const headers: Record<string, string> = { ...(param.headers ?? {}) };
  if (param.contentType && !Object.keys(headers).some((k) => k.toLowerCase() === "content-type")) {
    headers["content-type"] = param.contentType;
  }
  const res = await fetch(param.url, {
    method: param.method ?? "GET",
    headers,
    body: param.body,
  });
  const arrayBuffer = await res.arrayBuffer();
  const text = new TextDecoder().decode(arrayBuffer);
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  const outHeaders: Record<string, string> = {};
  res.headers.forEach((v, k) => {
    outHeaders[k] = v;
  });
  if (res.status >= 400 && param.throw !== false) {
    throw new Error(`Request failed, status ${res.status}`);
  }
  return { status: res.status, headers: outHeaders, arrayBuffer, json, text };
}

export class SuggestModal<T> {
  constructor(_app: unknown) {}
  setPlaceholder(_placeholder: string): void {}
  open(): void {}
}

export class FakeEl {
  tag = "div";
  children: FakeEl[] = [];
  textContent = "";
  className = "";
  readOnly = false;
  constructor(tag = "div") {
    this.tag = tag;
  }
  empty(): void {
    this.children = [];
  }
  createEl(tag: string, attrs?: { text?: string; cls?: string }): FakeEl {
    const el = new FakeEl(tag);
    if (attrs?.text) el.textContent = attrs.text;
    if (attrs?.cls) el.className = attrs.cls;
    this.children.push(el);
    return el;
  }
  createDiv(attrs?: { cls?: string }): FakeEl {
    return this.createEl("div", attrs);
  }
  createSpan(attrs?: { text?: string }): FakeEl {
    return this.createEl("span", attrs);
  }
  setText(text: string): void {
    this.textContent = text;
  }
  addEventListener(_type: string, _fn: () => void): void {}
  setAttribute(_name: string, _value: string): void {}
  setAttr(_name: string, _value: string): void {}
}

export class Setting {
  settingEl: FakeEl;
  name = "";
  desc = "";
  isHeading = false;
  constructor(containerEl: FakeEl) {
    this.settingEl = containerEl.createDiv({ cls: "setting-item" });
  }
  setName(name: string): this {
    this.name = name;
    this.settingEl.setAttribute("data-name", name);
    this.settingEl.createDiv({ cls: "setting-item-name" }).setText(name);
    return this;
  }
  setDesc(desc: string): this {
    this.desc = desc;
    this.settingEl.createDiv({ cls: "setting-item-description" }).setText(desc);
    return this;
  }
  setHeading(): this {
    this.isHeading = true;
    this.settingEl.className = "setting-item setting-item-heading";
    return this;
  }
  addText(
    cb: (component: {
      inputEl: FakeEl;
      setValue(v: string): unknown;
      setPlaceholder(p: string): unknown;
      setDisabled(d: boolean): unknown;
      onChange(fn: (v: string) => void): unknown;
    }) => void,
  ): this {
    const inputEl = this.settingEl.createEl("input");
    const component = {
      inputEl,
      setValue(v: string) {
        inputEl.textContent = v;
        return component;
      },
      setPlaceholder(_p: string) {
        return component;
      },
      setDisabled(_d: boolean) {
        return component;
      },
      onChange(_fn: (v: string) => void) {
        return component;
      },
    };
    cb(component);
    return this;
  }
  addToggle(
    cb: (component: {
      setValue(v: boolean): unknown;
      setDisabled(d: boolean): unknown;
      onChange(fn: (v: boolean) => void): unknown;
    }) => void,
  ): this {
    const component = {
      setValue(_v: boolean) {
        return component;
      },
      setDisabled(_d: boolean) {
        return component;
      },
      onChange(_fn: (v: boolean) => void) {
        return component;
      },
    };
    cb(component);
    return this;
  }
  addButton(
    cb: (component: {
      setButtonText(t: string): unknown;
      setCta(): unknown;
      onClick(fn: () => void): unknown;
    }) => void,
  ): this {
    const btn = this.settingEl.createEl("button");
    const component = {
      setButtonText(t: string) {
        btn.setText(t);
        return component;
      },
      setCta() {
        return component;
      },
      onClick(_fn: () => void) {
        return component;
      },
    };
    cb(component);
    return this;
  }
}

export class PluginSettingTab {
  app: unknown;
  containerEl = new FakeEl();
  constructor(app: unknown, _plugin: unknown) {
    this.app = app;
  }
  display(): void {}
  hide(): void {}
}

/** Every modal a command opens, so a test can drive its confirm/cancel. */
export const openedModals: FakeModal[] = [];

export class FakeModal {
  app: unknown;
  containerEl = new FakeEl();
  modalEl = new FakeEl();
  titleEl = new FakeEl();
  contentEl = new FakeEl();
  shouldRestoreSelection = false;
  constructor(app: unknown) {
    this.app = app;
  }
  setTitle(title: string): this {
    this.titleEl.setText(title);
    return this;
  }
  open(): void {
    openedModals.push(this);
  }
  close(): void {}
  onOpen(): void {}
  onClose(): void {}
}

/** Obsidian's Modal is an open/close shell with content elements. */
export class Modal extends FakeModal {}

export class ItemView {
  app: unknown;
  leaf: unknown;
  contentEl = new FakeEl();
  constructor(leaf: unknown) {
    this.leaf = leaf;
  }
  getViewType(): string {
    return "";
  }
  getDisplayText(): string {
    return "";
  }
}

export class Plugin {}

export class TFile {
  static [Symbol.hasInstance](v:unknown) {
    return !!v && typeof v==="object" && "path" in v && !("children" in v) && (!("kind" in v)||v.kind!=="folder");
  }
}

export class Vault {}

export function setIcon(_el: FakeEl, _id: string) {}
export function addIcon(_id:string,_svg:string) {}
