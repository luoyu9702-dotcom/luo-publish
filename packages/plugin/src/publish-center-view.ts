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
import { humanTitle } from "./publish-body";
import {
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
    contentEl.empty();
    const root = contentEl.createDiv({ cls: "luo-publish-center" });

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

    if (this.selectionSource !== file.path) {
      this.selectionSource = file.path;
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
    for (const meta of PLATFORM_META) {
      const locked = meta.tier === "pro" && !hasProPlatforms;
      if (locked) this.selected.delete(meta.id);

      const row = platSection.createDiv({ cls: "luo-publish-platform-row" });
      row.setAttr("data-platform",meta.id);
      if(locked)row.setAttr("data-locked","true");
      const left = row.createEl("label",{ cls: "luo-publish-platform-left" });
      const cb = left.createEl("input", { type: "checkbox" } as { text?: string; cls?: string }) as unknown as HTMLInputElement;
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
    const xhsSection = root.createDiv({ cls: "luo-publish-section" });
    xhsSection.createDiv({
      cls: "luo-publish-section-title",
      text: tr(`小红书卡片 · 3:4 · ${slides.length} 张`, `Xiaohongshu 3:4 cards (${slides.length} slides)`),
    });
    const xhsToggleRow = xhsSection.createDiv({ cls: "luo-publish-platform-left" });
    const xhsCb = xhsToggleRow.createEl("input") as unknown as HTMLInputElement;
    xhsCb.type = "checkbox";
    xhsCb.checked = this.autoXhsCards;
    xhsCb.addEventListener("change", () => {
      this.autoXhsCards = xhsCb.checked;
    });
    xhsToggleRow.createSpan({
      text: tr("纯文字笔记自动生成配图", "Auto-generate cards when note has no local images"),
    });
    const xhsSelect = xhsSection.createEl("select") as unknown as HTMLSelectElement;
    xhsSelect.setAttr("aria-label",tr("小红书主题","Card theme"));
    const canUseProXhs = hasProFeature(access, "xhs-card-themes");
    for (const theme of XHS_CARD_THEMES) {
      const opt = xhsSelect.createEl("option", {
        text: theme.tier === "pro" && !canUseProXhs ? `${theme.label} (Pro)` : theme.label,
      }) as unknown as HTMLOptionElement;
      opt.value = theme.id;
      opt.disabled = theme.tier === "pro" && !canUseProXhs;
      if (theme.id === this.xhsTheme) opt.selected = true;
    }
    xhsSelect.addEventListener("change", () => {
      this.xhsTheme = xhsSelect.value as XhsCardThemeId;
    });

    // WeChat Inline-CSS Theme section
    const wxSection = root.createDiv({ cls: "luo-publish-section" });
    wxSection.createDiv({
      cls: "luo-publish-section-title",
      text: tr("公众号排版", "WeChat inline-CSS theme"),
    });
    const wxSelect = wxSection.createEl("select") as unknown as HTMLSelectElement;
    wxSelect.setAttr("aria-label",tr("公众号主题","WeChat theme"));
    const canUseProWx = hasProFeature(access, "wechat-themes");
    for (const theme of WECHAT_THEMES) {
      const opt = wxSelect.createEl("option", {
        text: theme.tier === "pro" && !canUseProWx ? `${theme.label} (Pro)` : theme.label,
      }) as unknown as HTMLOptionElement;
      opt.value = theme.id;
      opt.disabled = theme.tier === "pro" && !canUseProWx;
      if (theme.id === this.wechatTheme) opt.selected = true;
    }
    wxSelect.addEventListener("change", () => {
      this.wechatTheme = wxSelect.value as WechatThemeId;
    });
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

    // Action bar
    const actions = root.createDiv({ cls: "luo-publish-actions gz-dock" });
    const chosen = [...this.selected].map(p => currentLocale() === "en" ? platformMeta(p).labelEn : platformMeta(p).label);
    const again = [...this.selected].some(p => ["queued", "filled", "published", "needs_review"].includes(statusMap[p] ?? ""));
    actions.createDiv({ cls: "luo-publish-targets", text: chosen.length
      ? tr("本次填入 · " + chosen.join("、"), "Targets · " + chosen.join(", "))
      : tr("请勾选本次平台", "Select targets") });
    const runBtn = actions.createEl("button", {
      cls: "mod-cta",
      text: this.busy ? tr("推送中…", "Pushing…") : again ? tr("再次填入所选平台", "Fill selected again") : tr("填入草稿 · "+chosen.length+" 个平台", "Fill drafts · "+chosen.length),
    }) as unknown as HTMLButtonElement;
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
        const extras: { html?: string; generatedImages?: Awaited<ReturnType<typeof rasterizeCardsToPushImages>> } = {};
        if (platform === "wechat") {
          extras.html = renderWechatHtml(markdown, this.wechatTheme, title);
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
