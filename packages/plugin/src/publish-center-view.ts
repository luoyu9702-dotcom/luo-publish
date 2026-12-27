import { wechatFields, titleCover } from "./draft-tools";
import { attachImages } from "./images";
import { restoreDraft, type PushDraftExtras } from "./status";
import { BOAT_ICON, brandLine } from "./brand";
import { ItemView, Notice, normalizePath, type TFile, type WorkspaceLeaf } from "obsidian";
import { currentLocale, tr } from "./i18n";
import {
  createOutboxFromNote,
  DRAFT_STATE_LABELS,
  slugFromBasename,
  type DraftState,
  type Platform,
} from "./outbox";
import { FREE_PLATFORMS, PLATFORM_META, isProPlatform, platformMeta } from "./platforms";
import { humanTitle,normalizeImageLinks } from "./publish-body";
import { previewRows } from "./preview";
function imageReferences(markdown:string):string[] {
  const matches=normalizeImageLinks(markdown).matchAll(/!\[[^\]]*\]\(([^)\s]+)\)/g);
  return [...new Set(Array.from(matches, m=>m[1]??"").filter(p=>p&&!/^(?:[a-z]+:|\/\/)/i.test(p)))];
}
import {
  renderCardSvg,
  rasterizeCardsToPushImages,
  splitMarkdownToCards,
  XHS_CARD_THEMES,
  type XhsCardThemeId,
} from "./renderers/xhs-cards";
import { renderWechatHtml, WECHAT_THEMES, type WechatThemeId } from "./renderers/wechat-html";
import { loadWorkspace, type DataStore } from "./settings";
import { pushDraft, readErrors, readStatus, type BridgeEndpoint } from "./status";
import { hasProFeature, resolveAccessFromData, startOptInTrial } from "./subscription/client";

export const PUBLISH_CENTER_VIEW_TYPE = "luo-publish-center";

export type PublishCenterDeps = {
  store: DataStore;
  endpoint: () => Promise<BridgeEndpoint | null>;
  openSettings: () => void;
  copyText: (text: string) => Promise<void>;
};

export class PublishCenterView extends ItemView {
  private selected = new Set<Platform>(FREE_PLATFORMS);
  private autoXhsCards = true;
  private xhsTheme: XhsCardThemeId = "minimal-light";
  private wechatTheme: WechatThemeId = "clean-classic";
  private busy = false;
  private digest?: string;
  private coverPath?: string;
  private persist = true;
  private selectionSource = "";

  constructor(
    leaf: WorkspaceLeaf,
    private readonly deps: PublishCenterDeps,
  ) {
    super(leaf);
  }

  getViewType(): string {
    return PUBLISH_CENTER_VIEW_TYPE;
  }

  getDisplayText(): string {
    return tr("稿舟发布中心", "稿舟 Center");
  }

  getIcon(): string {
    return BOAT_ICON;
  }

  async onOpen(): Promise<void> {
    await this.render();
  }

  async onClose(): Promise<void> {
    this.contentEl.empty();
  }

  async render(): Promise<void> {
    const { contentEl } = this;
    const last = contentEl.querySelector<HTMLElement>(".gz-center-scroll");
    const savedScroll = last?.scrollTop ?? 0;
    const expanded = new Set(Array.from(last?.querySelectorAll("details[open][data-gz-view]") ?? [], el => el.getAttribute("data-gz-view")));
    const previousSource = this.selectionSource;
    contentEl.empty();
    const shell=contentEl.createDiv({cls:"luo-publish-center gz-center-shell"});
    const root=shell.createDiv({cls:"gz-center-scroll"});

    const data = await this.deps.store.loadData();
    const access = resolveAccessFromData(data);
    const hasProPlatforms = hasProFeature(access, "pro-platforms");
    const ws = await loadWorkspace(this.deps.store);
    const file = this.app.workspace.getActiveFile();

    const titleBar=brandLine(root,tr("稿舟发布中心","稿舟 · Publish"));
    const prefs=titleBar.createEl("button",{text:tr("订阅","Plan"),cls:"gz-link"});
    prefs.addEventListener("click",()=>this.deps.openSettings());
    const header = root.createDiv({ cls: "luo-publish-header" });
    header.createDiv({
      cls: "luo-publish-note-name",
      text: file ? file.basename : tr("等待选择笔记", "No active note"),
    });
    const tierBadge = header.createEl("button",{
      cls: access.tier === "pro" ? "luo-publish-badge is-pro" : "luo-publish-badge",
      text:
        access.source === "subscription"
          ? `Pro (${access.plan})`
          : access.source === "trial"
            ? tr(`试用 ${access.remainingTrialDays}天`, `Trial ${access.remainingTrialDays}d`)
            : "Free",
    });
    tierBadge.addEventListener("click", () => this.deps.openSettings());

    if (!file || file.extension !== "md") {
      root.createEl("p", {cls:"gz-empty",
        text: tr(
          "打开一篇 Markdown 笔记，在这里选择平台、预览排版并填入草稿。",
          "Open any Markdown note to select target platforms and distribute drafts.",
        ),
      });
      const refreshBtn = root.createEl("button", { text: tr("刷新", "Refresh") });
      refreshBtn.addEventListener("click", () => void this.render());
      return;
    }

    const markdown = await this.app.vault.read(file);
    header.createSpan({cls:"gz-detail",text:tr(markdown.replace(/\s/g,"").length+" 字 · 默认填草稿",markdown.length+" characters · Drafts first")});
    let slug = "";
    try {
      slug = slugFromBasename(file.basename);
    } catch {
      slug = "";
    }
    let statusMap: Record<string, DraftState> = {};
    let errorMap: Record<string, string> = {};
    if (slug && this.app.vault.getAbstractFileByPath(normalizePath(`${ws.outboxDir}/${slug}/status.json`))) {
      try {
        statusMap = await readStatus(this.app.vault, slug, ws.outboxDir);
        errorMap = await readErrors(this.app.vault, slug, ws.outboxDir);
      } catch {
        // Ignore unreadable status
      }
    }

    if(!shell.isConnected)return;
    if (this.selectionSource !== file.path) {
      this.selectionSource = file.path;
      this.digest=undefined;
      this.coverPath=undefined;
      this.selected = new Set(FREE_PLATFORMS.filter(p => !statusMap[p] || statusMap[p] === "generated"));
    }


    // Platform checklist section
    const platSection = root.createDiv({ cls: "luo-publish-section gz-platforms" });
    const enabled=PLATFORM_META.filter(meta=>hasProPlatforms||meta.tier==="free");
    const all=enabled.every(meta=>this.selected.has(meta.id));
    const picks=platSection.createDiv({cls:"gz-picks"});
    picks.createSpan({text:tr("目标平台","Platforms"),cls:"luo-publish-section-title"});
    const toggle=picks.createEl("button",{cls:"gz-link",text:all?tr("清空","Clear"):tr("全选","Select all")});
    toggle.disabled=this.busy;
    toggle.addEventListener("click",()=>{this.selected=new Set(all?[]:enabled.map(m=>m.id));void this.render()});
    const symbols:Record<string,string>={x:"𝕏",xiaohongshu:"红",bilibili:"B",csdn:"C",zhihu:"知",juejin:"掘",wechat:"微",weibo:"博",toutiao:"头",jike:"即"};
    if (!all && this.selected.size) {
      const clear=picks.createEl("button",{cls:"gz-link",text:tr("清空","Clear")});
      clear.disabled=this.busy;
      clear.addEventListener("click",()=>{this.selected.clear();void this.render()});
    }
    for (const meta of PLATFORM_META) {
      const locked = meta.tier === "pro" && !hasProPlatforms;
      if (locked) this.selected.delete(meta.id);

      const row = platSection.createDiv({ cls: "luo-publish-platform-row" });
      row.setAttr("data-platform",meta.id);
      if(locked)row.setAttr("data-locked","true");
      const left = row.createEl("label",{ cls: "luo-publish-platform-left" });
      const cb = left.createEl("input", { type: "checkbox" });
      cb.type = "checkbox";
      cb.checked = !locked && this.selected.has(meta.id);
      if(cb.checked)row.setAttr("data-selected","true");
      cb.disabled = locked || this.busy;
      cb.addEventListener("change", () => {
        if (cb.checked) this.selected.add(meta.id);
        else this.selected.delete(meta.id);
        void this.render();
      });
      cb.setAttr("aria-label",tr(meta.label,meta.labelEn));
      left.createSpan({text:symbols[meta.id],cls:"gz-platform-symbol"}).setAttr("aria-hidden","true");
      left.createSpan({ text: tr(meta.label,meta.labelEn) });
      if (meta.tier === "pro") {
        left.createSpan({
          cls: locked ? "luo-publish-badge" : "luo-publish-badge is-pro",
          text: locked ? "Pro" : "Pro ✓",
        });
      }

      const state = statusMap[meta.id];
      if (state) {
        row.createSpan({
          cls: `luo-publish-status-pill is-${state}`,
          text: DRAFT_STATE_LABELS[state] ?? state,
        });
      }
      const id = meta.id;
      if((id==="x"||id==="weibo") && !locked && slug && this.app.vault.getAbstractFileByPath(normalizePath(ws.outboxDir+"/"+slug+"/"+id+".saved.json"))){
        const line=platSection.createDiv({cls:"gz-saved-copy"});
        line.createSpan({text:tr(meta.label+" · 本地已保存",meta.labelEn+" · Local copy")});
        const recover=line.createEl("button",{text:tr("恢复到编辑器","Restore to editor"),cls:"gz-link"});
        recover.disabled=this.busy || state==="queued";
        recover.addEventListener("click",()=>{
          if (this.busy) return;
          this.busy=true;
          recover.disabled=true;
          void this.deps.endpoint().then(async endpoint=>{
            if(!endpoint)throw Error("本地桥未启动");
            await restoreDraft(this.app.vault,slug,id,endpoint,ws.outboxDir);
            new Notice(tr("已入队恢复，仅填稿","Restoring to editor"));
          }).catch((error:unknown)=>new Notice(String(error))).finally(()=>{this.busy=false;void this.render()});
        });
      }
      if (errorMap[meta.id]) {
        platSection.createDiv({
          cls: "luo-publish-error-line",
          text: `${meta.label}: ${errorMap[meta.id]}`,
        });
      }
    }

    if (!hasProPlatforms) {
      const trialBar = platSection.createDiv({ cls: "luo-publish-actions" });
      const trialBtn = trialBar.createEl("button", {
        text: tr("免费试用 Pro · 7 天", "Start 7-day Pro trial"),
      });
      trialBtn.addEventListener("click", () => {
        void startOptInTrial(this.deps.store).then((res) => {
          new Notice(
            res.started
              ? tr("已开启 7 天 Pro 全功能试用！", "7-day Pro trial activated!")
              : tr("试用已用过，可在设置中激活订阅。", "Trial already used; activate a subscription in Settings."),
          );
          void this.render();
        });
      });
    }

    // Xiaohongshu 3:4 Card Generator section
    const slides = splitMarkdownToCards(markdown, file.basename);
    const localRefs = imageReferences(markdown);
    const xhsSection = root.createDiv({ cls: "luo-publish-section" });
    xhsSection.createDiv({
      cls: "luo-publish-section-title",
      text: localRefs.length ? tr("小红书 · 使用笔记配图 " + Math.min(localRefs.length, platformMeta("xiaohongshu").maxImages) + " 张", "Xiaohongshu · note images") : tr(`小红书卡片 · 3:4 · ${slides.length} 张`, `Xiaohongshu 3:4 cards (${slides.length} slides)`),
    });
    const xhsToggleRow = xhsSection.createDiv({ cls: "luo-publish-platform-left" });
    const xhsCb = xhsToggleRow.createEl("input");
    xhsCb.type = "checkbox";
    xhsCb.checked = this.autoXhsCards;
    xhsCb.addEventListener("change", () => {
      this.autoXhsCards = xhsCb.checked;
      void this.render();
    });
    xhsToggleRow.createSpan({
      text: tr("纯文字笔记自动生成配图", "Auto-generate cards when note has no local images"),
    });
    const xhsSelect = xhsSection.createEl("select");
    xhsSelect.setAttr("aria-label",tr("小红书主题","Card theme"));
    const canUseProXhs = hasProFeature(access, "xhs-card-themes");
    for (const theme of XHS_CARD_THEMES) {
      const opt = xhsSelect.createEl("option", {
        text: theme.tier === "pro" && !canUseProXhs ? `${theme.label} (Pro)` : theme.label,
      });
      opt.value = theme.id;
      opt.disabled = theme.tier === "pro" && !canUseProXhs;
      if (theme.id === this.xhsTheme) opt.selected = true;
    }
    xhsSelect.addEventListener("change", () => {
      this.xhsTheme = xhsSelect.value as XhsCardThemeId;
      void this.render();
    });

    if(!localRefs.length && this.autoXhsCards && this.selected.has("xiaohongshu")){
      const gallery=xhsSection.createEl("details",{cls:"gz-layout-preview"});
      gallery.setAttr("data-gz-view","cards");
      gallery.createEl("summary",{text:tr("查看卡片与分页","Preview cards")});
      gallery.addEventListener("toggle",()=>{
        if(!gallery.open||gallery.childElementCount>1)return;
        const strip=gallery.createDiv({cls:"gz-card-strip"});
        for(const page of slides) {
          const img=strip.createEl("img",{attr:{alt:page.index+"/"+page.total+" "+page.heading}});
          img.src="data:image/svg+xml;charset=utf-8,"+encodeURIComponent(renderCardSvg(page,this.xhsTheme));
        }
        if(slides.some(page=>page.truncated))gallery.createDiv({cls:"luo-publish-error-line",text:tr("已达配图上限，最后一张未完。","Image limit reached. Last slide is incomplete.")});
      });
    }
    // WeChat Inline-CSS Theme section
    const wxSection = root.createDiv({ cls: "luo-publish-section" });
    wxSection.createDiv({
      cls: "luo-publish-section-title",
      text: tr("公众号排版", "WeChat inline-CSS theme"),
    });
    const wxSelect = wxSection.createEl("select");
    wxSelect.setAttr("aria-label",tr("公众号主题","WeChat theme"));
    const canUseProWx = hasProFeature(access, "wechat-themes");
    for (const theme of WECHAT_THEMES) {
      const opt = wxSelect.createEl("option", {
        text: theme.tier === "pro" && !canUseProWx ? `${theme.label} (Pro)` : theme.label,
      });
      opt.value = theme.id;
      opt.disabled = theme.tier === "pro" && !canUseProWx;
      if (theme.id === this.wechatTheme) opt.selected = true;
    }
    wxSelect.addEventListener("change", () => {
      this.wechatTheme = wxSelect.value as WechatThemeId;
      void this.render();
    });
    if(this.selected.has("wechat")){
      const fields=wechatFields(markdown,humanTitle(markdown,file.basename));
      const opts=wxSection.createDiv({cls:"gz-draft-fields"});
      const label=opts.createEl("label",{text:tr("分享摘要","Summary")});
      const summary=label.createEl("textarea");
      summary.maxLength=120;
      summary.rows=3;
      summary.value=this.digest??fields.summary;
      const counter=opts.createEl("small",{text:summary.value.length+"/120"});
      summary.addEventListener("input",()=>{this.digest=summary.value;counter.setText(summary.value.length+"/120")});
      const cover=opts.createEl("label",{text:tr("封面 · 2.35:1","Cover · 2.35:1")}).createEl("input",{type:"text"});
      cover.placeholder=tr("留空按标题生成，或填写库内图片路径","Auto from title or vault image path");
      cover.value=this.coverPath??fields.cover;
      cover.addEventListener("input",()=>{this.coverPath=cover.value});
    }
    if([...this.selected].some(p=>["wechat","weibo","x"].includes(p))){
      const opt=wxSection.createEl("label",{cls:"gz-save-option"});
      const persist=opt.createEl("input",{type:"checkbox"});
      persist.checked=this.persist;
      persist.addEventListener("change",()=>{this.persist=persist.checked});
      opt.createSpan({text:tr("保存草稿（公众号、X 尝试存至平台，微博、X 保留库内图文副本）","Save drafts · WeChat and X on platform if available, Weibo and X in vault")});
    }
    const copyWxBtn = wxSection.createEl("button", {
      text: tr("复制公众号排版 HTML", "Copy styled WeChat HTML"),
    });
    copyWxBtn.addEventListener("click", () => {
      const title = humanTitle(markdown, file.basename);
      const html = renderWechatHtml(markdown, this.wechatTheme, title);
      void this.deps.copyText(html).then(() => {
        new Notice(tr("已复制公众号内联排版 HTML", "Copied WeChat inline-CSS HTML"));
      });
    });

    // Match the source and shaping used by pushDraft, including hand-edited outbox files.
    const previews = root.createDiv({ cls: "gz-views" });
    for (const platform of this.selected) {
      if (!["wechat", "xiaohongshu", "x", "weibo"].includes(platform)) continue;
      const meta = platformMeta(platform);
      const existing = this.app.vault.getFileByPath(normalizePath(ws.outboxDir + "/" + slug + "/" + platform + ".md"));
      const fromDraft = existing && platform !== "wechat" ? await this.app.vault.read(existing) : null;
      const raw = fromDraft ?? markdown;
      const row = previewRows(raw, file.basename, [platform])[0];
      if (!row || !previews.isConnected) continue;
      const detail = previews.createEl("details",{cls:"gz-layout-preview"});
      detail.setAttr("data-gz-view",platform);
      const from = fromDraft === null ? "" : tr(" · 已有稿", " · saved draft");
      const units = meta.limits.body ? " · " + row.chars + "/" + meta.limits.body : "";
      detail.createEl("summary",{text:meta.label + tr("排版预览", " preview") + from + units});
      detail.addEventListener("toggle", () => {
        if (!detail.open || detail.childElementCount > 1) return;
        for (const note of row.notes) detail.createDiv({cls:"luo-publish-error-line",text:note});
        if (row.title && !(meta.contentKind==="short-post" && row.markdown.startsWith(row.title))) {
          detail.createDiv({cls:"gz-draft-heading",text:row.title});
        }
        if (platform === "wechat") {
          const html=renderWechatHtml(markdown,this.wechatTheme,humanTitle(markdown,file.basename));
          if(localRefs.length)detail.createDiv({cls:"gz-media-caption",text:tr("可附一张文末本地图，其余图片请在后台添加。","One final local image is supported. Add other images in the editor.")});
          // Only our own escaped inline renderer is accepted here, never arbitrary source HTML.
          const parsed=new DOMParser().parseFromString(html,"text/html");
          detail.createDiv({cls:"gz-wx-reading"}).replaceChildren(...Array.from(parsed.body.childNodes));
        } else {
          detail.createDiv({cls:"gz-preview-copy",text:row.markdown.trimEnd()});
          const files = imageReferences(raw);
          if (files.length) detail.createDiv({cls:"gz-media-caption",text:tr("配图顺序","Image order")+" · "+files.slice(0,meta.maxImages).map(f=>f.split("/").pop()).join(" / ")});
          if (files.length>meta.maxImages) detail.createDiv({cls:"luo-publish-error-line",text:tr("超出平台图片上限，仅取前 ","Image limit. Only using the first ")+meta.maxImages});
        }
      });
    }

    // Action bar
    const actions = shell.createDiv({ cls: "luo-publish-actions gz-dock" });
    const chosen = [...this.selected].map(p => currentLocale() === "en" ? platformMeta(p).labelEn : platformMeta(p).label);
    const again = [...this.selected].some(p => ["queued", "filled", "saved", "published", "needs_review"].includes(statusMap[p] ?? ""));
    actions.createDiv({ cls: "luo-publish-targets", text: chosen.length
      ? tr("本次填入 · " + chosen.join("、"), "Targets · " + chosen.join(", "))
      : tr("请勾选本次平台", "Select targets") });
    const runBtn = actions.createEl("button", {
      cls: "mod-cta",
      text: this.busy ? tr("推送中…", "Pushing…") : again ? tr("再次填入所选平台", "Fill selected again") : tr("填入草稿 · "+chosen.length+" 个平台", "Fill drafts · "+chosen.length),
    });
    runBtn.disabled = this.busy || !chosen.length;
    runBtn.addEventListener("click", () => {
      void this.distributeSelected(file, markdown, ws.outboxDir, hasProPlatforms);
    });

    const failedPlatforms = (Object.keys(statusMap) as Platform[]).filter((p) => statusMap[p] === "failed" && (hasProPlatforms || !isProPlatform(p)));
    if (failedPlatforms.length > 0 && slug) {
      const retryBtn = actions.createEl("button", {
        text: tr(`重试失败 (${failedPlatforms.length})`, `Retry failed (${failedPlatforms.length})`),
      });
      retryBtn.disabled = this.busy;
      retryBtn.addEventListener("click", () => {
        void this.retryPlatforms(slug, failedPlatforms, markdown, file, ws.outboxDir);
      });
    }

    const refreshBtn = actions.createEl("button", { text: tr("刷新", "Refresh") });
    refreshBtn.addEventListener("click", () => void this.render());

    // Pre-publish manual checklist for currently selected platforms
    const activeSelected = [...this.selected].filter((p) => !isProPlatform(p) || hasProPlatforms);
    if (activeSelected.length > 0) {
      const checkSection = root.createDiv({ cls: "luo-publish-section" });
      checkSection.createDiv({
        cls: "luo-publish-section-title",
        text: tr("发布前检查", "Web editor pre-publish checklist"),
      });
      const isEn = currentLocale() === "en";
      for (const pid of activeSelected) {
        const meta = platformMeta(pid);
        const steps = isEn ? meta.manualStepsEn : meta.manualSteps;
        checkSection.createEl("p", {
          text: `${isEn ? meta.labelEn : meta.label}：${steps.join("；")}`,
        });
      }
    }
    if (previousSource === file.path && shell.isConnected) {
      for (const el of Array.from(root.querySelectorAll<HTMLDetailsElement>("details[data-gz-view]"))) {
        if (expanded.has(el.getAttribute("data-gz-view"))) el.open = true;
      }
      root.scrollTop=savedScroll;
    }
  }

  private async distributeSelected(
    file: TFile,
    markdown: string,
    outboxDir: string,
    hasProPlatforms: boolean,
  ): Promise<void> {
    const targets = [...this.selected].filter((p) => !isProPlatform(p) || hasProPlatforms);
    if (targets.length === 0) {
      new Notice(tr("请至少勾选一个平台", "Select at least one platform"));
      return;
    }
    if (this.busy) return;
    const target = await this.deps.endpoint();
    if (this.busy) return;
    if (!target) {
      new Notice(tr("本地桥未启动", "Local bridge is not running"));
      return;
    }
    this.busy = true;
    await this.render();
    try {
      const slug = slugFromBasename(file.basename);
      await this.pushPlatforms(slug, targets, markdown, file, target, outboxDir);
    } catch (err) {
      new Notice(err instanceof Error ? err.message : tr("分发失败", "Distribution failed"));
    } finally {
      this.busy = false;
      await this.render();
    }
  }

  private async retryPlatforms(
    slug: string,
    platforms: Platform[],
    markdown: string,
    file: TFile,
    outboxDir: string,
  ): Promise<void> {
    if (this.busy) return;
    const target = await this.deps.endpoint();
    if (this.busy) return;
    if (!target) {
      new Notice(tr("本地桥未启动", "Local bridge is not running"));
      return;
    }
    this.busy = true;
    await this.render();
    try {
      await this.pushPlatforms(slug, platforms, markdown, file, target, outboxDir);
    } catch (err) {
      new Notice(err instanceof Error ? err.message : tr("重试失败", "Retry failed"));
    } finally {
      this.busy = false;
      await this.render();
    }
  }

  private async pushPlatforms(
    slug: string,
    platforms: Platform[],
    markdown: string,
    file: TFile,
    endpoint: BridgeEndpoint,
    outboxDir: string,
  ): Promise<void> {
    const { basename } = file;
    const title = humanTitle(markdown, basename);
    const { notes } = await createOutboxFromNote(this.app.vault, file, {}, outboxDir, platforms, true);
    let queued = 0;
    for (const platform of platforms) {
      try {
        const extras: PushDraftExtras = {persist:this.persist};
        if (platform === "wechat") {
          extras.html = renderWechatHtml(markdown, this.wechatTheme, title);
          const fields = wechatFields(markdown,title);
          extras.summary = this.digest?.trim() || fields.summary;
          const cover=(this.coverPath??fields.cover).trim();
          if(cover){
            const image=await attachImages(this.app.vault,[cover],file.parent?.path??"",1);
            if(!image.images[0]||!/^image\/(jpeg|png|webp)$/.test(image.images[0].mime)) throw Error("封面未找到或格式不支持，请选择库内 JPG、PNG 或 WebP");
            extras.cover=image.images[0];
          } else extras.cover=titleCover(this.contentEl.ownerDocument,title);
        }
        if (platform === "xiaohongshu" && this.autoXhsCards) {
          const maxCards = platformMeta("xiaohongshu").maxImages;
          const slides = splitMarkdownToCards(markdown, basename, maxCards);
          if (slides.some(slide => slide.truncated)) {
            notes.push(tr("小红书卡片达到 " + maxCards + " 张上限，最后一张标有未完", "Card limit reached. The last slide is marked incomplete."));
          }
          const generated = await rasterizeCardsToPushImages(slides, this.xhsTheme, "稿舟", maxCards);
          if (generated.length > 0) extras.generatedImages = generated;
        }
        await pushDraft(this.app.vault, slug, platform, endpoint, false, collected => notes.push(...collected), outboxDir, extras);
        this.selected.delete(platform);
        queued++;
      } catch (err) {
        notes.push(platformMeta(platform).label + "：" + String(err));
      }
    }
    new Notice([tr("已入队 " + queued + "/" + platforms.length, "Queued " + queued + "/" + platforms.length), ...notes].join("\n"), 9000);
  }
}
