/**
 * Declarative, hot-updatable selector rule table.
 *
 * Bundled defaults ensure offline reliability; subscribed users can receive
 * Ed25519-signed cloud updates (`selectors.json`) via the local Obsidian bridge
 * (`GET /rules`) whenever a publishing platform updates its DOM.
 */
export type PlatformSelectorRule = {
  editorUrl: string;
  urlPatterns: string[];
  titleSelectors: string[];
  bodySelectors: string[];
  missingReason: string;
  singleBox?: boolean;
};

export type SelectorRuleBundle = {
  version: string;
  updatedAt: string;
  platforms: Partial<Record<string, PlatformSelectorRule>>;
  signature?: string;
};

export const DEFAULT_SELECTOR_RULES = {
  zhihu: {
    editorUrl: "https://zhuanlan.zhihu.com/write",
    urlPatterns: ["https://zhuanlan.zhihu.com/write*"],
    titleSelectors: [
      ".WriteIndex-titleInput textarea",
      ".WriteIndex-titleInput input",
      "textarea[placeholder*='标题']",
      "input[placeholder*='标题']",
    ],
    bodySelectors: [".public-DraftEditor-content", "div[contenteditable='true']"],
    missingReason: "未找到知乎标题或正文编辑区",
  },
  juejin: {
    editorUrl: "https://juejin.cn/editor/drafts/new",
    urlPatterns: ["https://juejin.cn/editor/drafts/*"],
    titleSelectors: [".title-input input", "input[placeholder*='输入文章标题']", "input[placeholder*='标题']"],
    bodySelectors: [".bytemd-editor .CodeMirror", ".bytemd-editor textarea", "div[contenteditable='true']"],
    missingReason: "未找到掘金标题或正文编辑区",
  },
  wechat: {
    editorUrl:
      "https://mp.weixin.qq.com/cgi-bin/appmsg?t=media/appmsg_edit_v2&action=edit&isNew=1&type=10&createType=100&lang=zh_CN",
    urlPatterns: ["https://mp.weixin.qq.com/cgi-bin/appmsg*"],
    titleSelectors: [".title-editor__input .ProseMirror[contenteditable='true']", ".title-editor-overlay [data-placeholder='请在这里输入标题']", "textarea#title", "input#title", "#title[contenteditable=true]", "#title", "textarea[name='title']", "input[placeholder*='请在这里输入标题']"],
    bodySelectors: [
      "#ueditor_0 .ProseMirror[contenteditable=true]",
      ".mock-iframe-body .view .ProseMirror[contenteditable=true]",
      ".ProseMirror[contenteditable='true']",
      "#ueditor_0",
      "div.edui-body-container[contenteditable='true']",
      "#js_editor [contenteditable=true]",
    ],
    missingReason: "未找到微信公众号标题或正文编辑区，请检查新建文章页是否加载完成",
  },
  weibo: {
    editorUrl: "https://weibo.com/",
    urlPatterns: ["https://weibo.com/*"],
    titleSelectors: [],
    bodySelectors: [
      ".woo-modal-main .wbpro-layer textarea[placeholder*='有什么新鲜事']",
      "textarea.Form_input_3JT2Q",
      "textarea[placeholder*='有什么新鲜事']",
      "textarea[node-type='textEl']",
      "div[contenteditable='true'][role='textbox']",
    ],
    missingReason: "未找到微博发帖输入框，请打开发帖框",
    singleBox: true,
  },
  toutiao: {
    editorUrl: "https://mp.toutiao.com/profile_v4/graphic/publish",
    urlPatterns: ["https://mp.toutiao.com/profile_v4/graphic/publish*"],
    titleSelectors: [
      ".publish-editor-title-inner textarea",
      "textarea[placeholder*='请输入文章标题']",
      "input[placeholder*='请输入文章标题']",
    ],
    bodySelectors: [".ProseMirror[contenteditable='true']", "div[contenteditable='true']"],
    missingReason: "未找到今日头条标题或正文编辑区，请检查文章编辑页",
  },
  jike: {
    editorUrl: "https://web.okjike.com/",
    urlPatterns: ["https://web.okjike.com/*"],
    titleSelectors: [],
    bodySelectors: [
      ".content-editor [data-lexical-editor=true][role=textbox]",
      "textarea[placeholder*='分享你的想法']",
      "textarea[placeholder*='说点什么']",
      "div[contenteditable='true'][role='textbox']",
      "textarea",
    ],
    missingReason: "未找到即刻动态输入框，请打开动态编辑框",
    singleBox: true,
  },
} satisfies Record<string, PlatformSelectorRule>;
