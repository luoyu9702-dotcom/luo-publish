import { injectImages } from "./inject";
import type { FillResult, PushImage } from "./types";

/**
 * Put the images into the editor's file input and fire change, so the page
 * starts its own upload. This function is injected into the page, so it must
 * not call other module functions and must not click 发布.
 */
export function applyImageUpload(images: PushImage[], root: ParentNode = document): FillResult | Promise<FillResult> {
  if (images.length === 0) return { ok: true };
  /** The hidden file input behind each platform's image button. */
  const FILE_INPUT_SELECTORS = ['input[type="file"][accept*="image"]', 'input[type="file"]'];

  function base64ToBytes(base64: string): Uint8Array<ArrayBuffer> {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }

  const imageMode = typeof location !== "undefined" && location.hostname === "creator.xiaohongshu.com";
  if (imageMode) {
    const tabs = Array.from(root.querySelectorAll<HTMLElement>(".creator-tab, [role=tab]"));
    const tab = tabs.find(el => {
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.right > 0 && /^(上传图文|图文发布|发图文)$/.test(el.textContent?.trim() ?? "");
    });
    if (tab && !tab.matches(".active, .selected, [aria-selected=true]") && !tab.dataset.luoSelected) {
      tab.dataset.luoSelected = "1";
      tab.click();
      return { ok: false, reason: "正在切换小红书图文模式" };
    }
  }
  const host = typeof location === "undefined" ? "" : location.hostname;
  const selector = host === "web.okjike.com" ? ".mantine-Dropzone-root"
    : host === "weibo.com" ? ".woo-modal-main .wbpro-layer"
    : host === "x.com" || host === "twitter.com" ? "[role=dialog]" : "";
  const scope = selector ? root.querySelector(selector) : root;
  if (!scope) return { ok: false, reason: "等待当前编辑器的图片入口" };
  let input: Element | null = null;
  if (selector || imageMode) {
    input = Array.from(scope.querySelectorAll<HTMLInputElement>('input[type="file"]')).find(el =>
      !el.disabled && (images.length === 1 || el.multiple) && /image|\.(png|jpe?g|webp)/i.test(el.accept)) ?? null;
  } else {
    for (const fileSelector of FILE_INPUT_SELECTORS) {
      input = scope.querySelector(fileSelector);
      if (input) break;
    }
  }
  if (!input) return { ok: false, reason: "未找到图片上传入口" };

  const node = input as HTMLInputElement;
  // X mirrors each attachment in a background div. Only the img in
  // its attachment area represents a file. Ignore avatars and toolbar icons.
  const previewSelector = host === "x.com" || host === "twitter.com"
    ? '[data-testid="attachments"] img'
    : host === "web.okjike.com" ? "img:not(.mantine-Avatar-image)" : "img.woo-picture-img";
  const previews = () => Array.from(scope.querySelectorAll<HTMLImageElement>(previewSelector))
    .filter(img => {
      if (img.hidden || !img.complete || !img.naturalWidth) return false;
      const rect = img.getBoundingClientRect();
      return rect.width >= 46 && rect.height >= 46;
    });
  if (selector && previews().length) return { ok: false, reason: "编辑器已存在图片，已停止写入" };
  const files = images.map((image) => new File([base64ToBytes(image.data)], image.name, { type: image.mime }));
  let assigned = false;
  if (typeof DataTransfer !== "undefined") {
    const transfer = new DataTransfer();
    for (const file of files) transfer.items.add(file);
    node.files = transfer.files;
    assigned = true;
  }
  if (!assigned) {
    // No DataTransfer (old engines, tests): define files directly and let change carry them.
    Object.defineProperty(node, "files", { value: files, configurable: true });
  }
  if (typeof node.dispatchEvent === "function" && typeof Event !== "undefined") {
    node.dispatchEvent(new Event("change", { bubbles: true }));
  }
  if (!selector) return { ok: true };
  const verify = async (): Promise<FillResult> => {
    let stable = 0;
    let count = 0;
    for (let i = 0; i < 60; i++) {
      await new Promise(resolve => self.setTimeout(resolve, 400));
      count = previews().length;
      stable = count === images.length ? stable + 1 : 0;
      if (stable >= 4) return { ok: true };
    }
    return { ok: false, reason: "图片预览读回 " + count + "/" + images.length + "，请检查编辑器，勿重复分发" };
  };
  return verify();
}

/** Upload the payload images into the open editor tab, retrying until the file input mounts. */
export async function uploadImages(tabId: number, images: PushImage[], fallback: string): Promise<FillResult> {
  return injectImages(tabId, applyImageUpload, images, fallback);
}
