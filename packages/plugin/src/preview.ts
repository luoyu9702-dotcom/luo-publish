import { Modal, Notice, Setting, type App, type Plugin, type TFile } from "obsidian";
import { COPY, tr } from "./i18n";
import { createOutboxFromNote } from "./outbox";
import { FREE_PLATFORMS, platformMeta, type Platform } from "./platforms";
import { humanTitle, sanitizePublishBody, shapeDraft, weightedLength } from "./publish-body";
import { loadWorkspace } from "./settings";

/**
 * Pre-publish preview: what each platform will actually receive, before any
 * task folder is written. Pure data first (testable), modal second.
 */
export type PreviewRow = {
  platform: Platform;
  label: string;
  title: string;
  markdown: string;
  notes: string[];
  chars: number;
  limitText: string;
};

export function previewRows(
  body: string,
  titleHint: string,
  platforms: readonly Platform[] = FREE_PLATFORMS,
): PreviewRow[] {
  const title = humanTitle(body, titleHint);
  const article = sanitizePublishBody(body, title);
  return platforms.map((id) => {
    const meta = platformMeta(id);
    const item = shapeDraft(meta.id, title, article);
    const chars = meta.limits.weightedBody ? weightedLength([item.title, item.markdown].filter(Boolean).join("\n\n")) : [...item.markdown].length;
    const limit = meta.limits.body ?? meta.limits.minBody;
    const limitText = limit
      ? meta.limits.weightedBody
        ? ` / 上限 ${limit}（中文按 2 字计）`
        : ` / 上限 ${limit}`
      : "";
    return {
      platform: meta.id,
      label: meta.label,
      title: item.title,
      markdown: item.markdown,
      notes: item.notes,
      chars,
      limitText,
    };
  });
}

function previewSnippet(markdown: string): string {
  const text = markdown.replace(/\s+/g, " ").trim();
  return text.length > 180 ? `${text.slice(0, 180)}…` : text;
}

export class PreviewModal extends Modal {
  private readonly titles: Partial<Record<Platform, string>> = {};

  constructor(
    app: App,
    private readonly rows: PreviewRow[],
    private readonly onConfirm: (titles: Partial<Record<Platform, string>>) => void | Promise<void>,
  ) {
    super(app);
  }

  onOpen(): void {
    this.setTitle(tr("发布前预览", "Pre-publish preview"));
    const { contentEl } = this;
    contentEl.empty();
    contentEl.createEl("p", {
      text: tr(
        "标题可以直接改；确认后按新标题重新生成正文，再写入任务夹。",
        "Edit any platform title below; drafts will be regenerated with your titles before saving.",
      ),
    });

    for (const row of this.rows) {
      const section = contentEl.createDiv();
      new Setting(section).setName(row.label).setHeading();
      new Setting(section).setName(tr("标题", "Title")).addText((text) => {
        text.setValue(row.title).onChange((value) => {
          this.titles[row.platform] = value.trim();
        });
      });
      section.createEl("p", { text: tr(`正文 ${row.chars} 字${row.limitText}`, `Body ${row.chars} chars${row.limitText}`) });
      for (const note of row.notes) {
        section.createEl("p", { text: `⚠️ ${note}` });
      }
      const box = section.createEl("blockquote");
      box.setText(previewSnippet(row.markdown) || tr("（正文为空）", "(Empty body)"));
    }

    const buttons = contentEl.createDiv({ cls: "luo-publish-confirm-buttons" });
    buttons.createEl("button", { text: tr("取消", "Cancel") }).addEventListener("click", () => this.close());
    buttons
      .createEl("button", { text: tr("确认创建任务", "Create draft task"), cls: "mod-cta" })
      .addEventListener("click", () => {
        this.close();
        void this.onConfirm({ ...this.titles });
      });
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

export const PREVIEW_COMMAND_ID = "preview-outbox";
export const PREVIEW_COMMAND_NAME = "预览分发草稿";

export function registerPreviewCommand(plugin: Plugin): void {
  plugin.addCommand({
    id: PREVIEW_COMMAND_ID,
    name: COPY.commands.previewOutbox(),
    callback: () => {
      const file = plugin.app.workspace.getActiveFile();
      if (!file || file.extension !== "md") {
        new Notice("没有打开的 Markdown 笔记");
        return;
      }
      void (async () => {
        try {
          const body = await plugin.app.vault.read(file as TFile);
          const rows = previewRows(body, file.basename);
          new PreviewModal(plugin.app, rows, async (titles) => {
            try {
              const ws = await loadWorkspace(plugin);
              const created = await createOutboxFromNote(plugin.app.vault, file, titles, ws.outboxDir);
              new Notice(`已创建分发任务 ${created.dir}`);
            } catch (err) {
              new Notice(err instanceof Error ? err.message : "创建分发任务失败");
            }
          }).open();
        } catch (err) {
          new Notice(err instanceof Error ? err.message : "读取笔记失败");
        }
      })();
    },
  });
}
