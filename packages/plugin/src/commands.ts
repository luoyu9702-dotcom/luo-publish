import { FREE_PLATFORMS } from "./platforms";
import { hasProFeature, resolveAccessFromData } from "./subscription/client";
import { Modal, Notice, Plugin, SuggestModal, type App, TFile } from "obsidian";
import { recoverPush } from "./fallback";
import { COPY } from "./i18n";
import { formatShanghaiStamp, planIngest, type Domain, type IngestDirs } from "./ingest";
import { findIngestedRawPath } from "./ingest-gate";
import {
  createOutboxFromNote,
  FILLABLE_PLATFORMS,
  STATUS_KEY_LABELS,
  slugFromBasename,
  type Platform,
} from "./outbox";
import {
  autoPublishPlatforms,
  DEFAULT_DOMAINS,
  loadWorkspace,
  type AutoPublishSettings,
  type DomainChoice,
  type WorkspaceSettings,
} from "./settings";
import {
  PLATFORM_CHOICES,
  listOutboxSlugs,
  markPublished,
  pushDraft,
  readErrors,
  readStatus,
  statusLines,
  suggestPlatforms,
  suggestSlugs,
  type BridgeEndpoint,
} from "./status";
import { appendLog, buildSourceSummary, copyNote, upsertIndex, writeSourceSummary } from "./vault-io";

export const INGEST_COMMAND_ID = "ingest-current-note";
export const INGEST_COMMAND_NAME = "入库当前笔记";
export const OUTBOX_COMMAND_ID = "create-outbox";
export const OUTBOX_COMMAND_NAME = "创建分发任务";
export const PUSH_COMMAND_ID = "push-draft";
export const PUSH_COMMAND_NAME = "推送到浏览器草稿";
export const PUBLISHED_COMMAND_ID = "mark-published";
export const PUBLISHED_COMMAND_NAME = "标记已发布";
export const FALLBACK_COMMAND_ID = "copy-open-compose";
export const FALLBACK_COMMAND_NAME = "复制并打开创作页";
export const DISTRIBUTE_COMMAND_ID = "one-click-distribute";
export const DISTRIBUTE_COMMAND_NAME = "一键分发";
export const PUBLISH_ALL_COMMAND_ID = "one-click-publish";
export const PUBLISH_ALL_COMMAND_NAME = "一键发布";
export const STATUS_VIEW_COMMAND_ID = "view-distribute-status";
export const STATUS_VIEW_COMMAND_NAME = "查看分发状态";

export const DOMAIN_CHOICES: DomainChoice[] = [...DEFAULT_DOMAINS];

export function suggestDomains(query: string, choices: readonly DomainChoice[] = DOMAIN_CHOICES): Domain[] {
  const q = query.trim().toLowerCase();
  return choices
    .filter((choice) => {
      if (!q) return true;
      return choice.id.toLowerCase().includes(q) || choice.label.toLowerCase().includes(q);
    })
    .map((choice) => choice.id);
}

export function ingestBlockedReason(file: { extension: string } | null): string | null {
  if (!file) return "没有打开的笔记";
  if (file.extension !== "md") return "当前文件不是 Markdown 笔记";
  return null;
}

export async function runIngest(
  vault: App["vault"],
  file: TFile,
  domain: Domain,
  dirs: IngestDirs = {},
): Promise<void> {
  const plan = planIngest("", file.path, domain, dirs);
  await copyNote(vault, file, plan.rawDest);
  const ingested = formatShanghaiStamp(new Date()).slice(0, 10);
  const summary = buildSourceSummary({
    title: file.basename,
    rawPath: plan.rawDest,
    ingested,
  });
  await writeSourceSummary(vault, plan.sourceWikiPath, summary);
  await appendLog(vault, plan.logLine, dirs.wikiDir);
  await upsertIndex(vault, domain, plan.indexStub, dirs.wikiDir);
}

class DomainSuggestModal extends SuggestModal<Domain> {
  constructor(
    app: App,
    private readonly choices: readonly DomainChoice[],
    private readonly onChoose: (domain: Domain) => void,
  ) {
    super(app);
    this.setPlaceholder("选择入库领域");
  }

  getSuggestions(query: string): Domain[] {
    return suggestDomains(query, this.choices);
  }

  renderSuggestion(value: Domain, el: HTMLElement): void {
    const label = this.choices.find((choice) => choice.id === value)?.label ?? value;
    el.setText(`${label} (${value})`);
  }

  onChooseSuggestion(item: Domain): void {
    this.onChoose(item);
  }
}

async function accessiblePlatforms(plugin: Plugin) {
  const access = resolveAccessFromData(await plugin.loadData?.());
  return hasProFeature(access, "pro-platforms") ? FILLABLE_PLATFORMS : FREE_PLATFORMS;
}

export function registerOutboxCommand(plugin: Plugin): void {
  plugin.addCommand({
    id: OUTBOX_COMMAND_ID,
    name: COPY.commands.createOutbox(),
    callback: () => {
      const file = plugin.app.workspace.getActiveFile();
      const blocked = ingestBlockedReason(file);
      if (blocked || !file) {
        new Notice(blocked ?? "没有打开的笔记");
        return;
      }
      void (async () => {
        try {
          const ws = await loadWorkspace(plugin);
          const { dir, notes } = await createOutboxFromNote(plugin.app.vault, file, {}, ws.outboxDir, await accessiblePlatforms(plugin), true);
          const message = `已创建分发任务 ${dir}`;
          new Notice(notes.length > 0 ? `${message}\n${notes.join("\n")}` : message);
        } catch (err) {
          const message = err instanceof Error ? err.message : "创建分发任务失败";
          new Notice(message);
        }
      })();
    },
  });
}

function platformLabel(platform: Platform): string {
  return PLATFORM_CHOICES.find((choice) => choice.id === platform)?.label ?? platform;
}

class SlugSuggestModal extends SuggestModal<string> {
  constructor(
    app: App,
    private readonly slugs: string[],
    private readonly onChoose: (slug: string) => void,
  ) {
    super(app);
    this.setPlaceholder("选择分发任务");
  }

  getSuggestions(query: string): string[] {
    return suggestSlugs(this.slugs, query);
  }

  renderSuggestion(value: string, el: HTMLElement): void {
    el.setText(value);
  }

  onChooseSuggestion(item: string): void {
    this.onChoose(item);
  }
}

class PlatformSuggestModal extends SuggestModal<Platform> {
  constructor(
    app: App,
    private readonly onChoose: (platform: Platform) => void,
  ) {
    super(app);
    this.setPlaceholder("选择平台");
  }

  getSuggestions(query: string): Platform[] {
    return suggestPlatforms(query);
  }

  renderSuggestion(value: Platform, el: HTMLElement): void {
    el.setText(`${platformLabel(value)} (${value})`);
  }

  onChooseSuggestion(item: Platform): void {
    this.onChoose(item);
  }
}

async function chooseOutboxTarget(
  plugin: Plugin,
  onChoose: (slug: string, platform: Platform, ws: WorkspaceSettings) => void,
): Promise<void> {
  const ws = await loadWorkspace(plugin);
  const slugs = listOutboxSlugs(
    plugin.app.vault.getFiles().map((file) => file.path),
    ws.outboxDir,
  );
  if (slugs.length === 0) {
    new Notice("没有分发任务");
    return;
  }
  new SlugSuggestModal(plugin.app, slugs, (slug) => {
    new PlatformSuggestModal(plugin.app, (platform) => {
      onChoose(slug, platform, ws);
    }).open();
  }).open();
}

export function registerFallbackCommand(
  plugin: Plugin,
  run: (slug: string, platform: Platform, outboxDir?: string) => Promise<void>,
): void {
  plugin.addCommand({
    id: FALLBACK_COMMAND_ID,
    name: COPY.commands.copyOpen(),
    callback: () => {
      void chooseOutboxTarget(plugin, (slug, platform, ws) => {
        void run(slug, platform, ws.outboxDir).then(
          () => {
            new Notice(`已复制草稿并打开${platformLabel(platform)}创作页`);
          },
          (err: unknown) => {
            const message = err instanceof Error ? err.message : "复制并打开失败";
            new Notice(message);
          },
        );
      });
    },
  });
}

export function registerStatusCommands(
  plugin: Plugin,
  endpoint: () => Promise<BridgeEndpoint | null>,
  fallback?: (slug: string, platform: Platform, outboxDir?: string) => Promise<void>,
): void {
  plugin.addCommand({
    id: PUSH_COMMAND_ID,
    name: COPY.commands.pushDraft(),
    callback: () => {
      void chooseOutboxTarget(plugin, (slug, platform, ws) => {
        void (async () => {
          try {
            if (!(await accessiblePlatforms(plugin)).includes(platform)) {
              new Notice("此平台需要 Pro 权限");
              return;
            }
            const vault = plugin.app.vault;
            const dir = ws.outboxDir + "/" + slug;
            if (!vault.getAbstractFileByPath(dir + "/" + platform + ".md")) {
              const status = vault.getAbstractFileByPath(dir + "/status.json");
              const metadata:unknown = status instanceof TFile ? JSON.parse(await vault.read(status)) : null;
              const source = metadata && typeof metadata==="object" && "source" in metadata ? metadata.source : null;
              const file = typeof source === "string" ? vault.getAbstractFileByPath(source) : null;
              if (!(file instanceof TFile) || file.extension !== "md" || slugFromBasename(file.basename) !== slug) {
                new Notice("找不到任务原笔记，请打开原笔记后重新创建分发任务");
                return;
              }
              await createOutboxFromNote(vault, file, {}, ws.outboxDir, [platform], true);
            }
          } catch (error) {
            new Notice(String(error));
            return;
          }
          if (!fallback) {
            const target = await endpoint();
            if (!target) {
              new Notice("桥未启动");
              return;
            }
            try {
              const notes: string[] = [];
              await pushDraft(
                plugin.app.vault,
                slug,
                platform,
                target,
                false,
                (collected) => notes.push(...collected),
                ws.outboxDir,
              );
              const message = `已加入浏览器队列 ${slug} / ${platformLabel(platform)}。在扩展中点「拉取并填入」。`;
              new Notice(notes.length > 0 ? `${message}\n${notes.join("\n")}` : message);
            } catch (err) {
              const message = err instanceof Error ? err.message : "推送失败";
              new Notice(message);
            }
            return;
          }
          const notes: string[] = [];
          const result = await recoverPush({
            push: async () => {
              const target = await endpoint();
              if (!target) throw new Error("桥未启动");
              await pushDraft(
                plugin.app.vault,
                slug,
                platform,
                target,
                false,
                (collected) => notes.push(...collected),
                ws.outboxDir,
              );
            },
            fallback: () => fallback(slug, platform, ws.outboxDir),
          });
          if (!result.ok) {
            new Notice(result.error);
            return;
          }
          if (result.via === "push") {
            const message = `已加入浏览器队列 ${slug} / ${platformLabel(platform)}。在扩展中点「拉取并填入」。`;
            new Notice(notes.length > 0 ? `${message}\n${notes.join("\n")}` : message);
            return;
          }
          new Notice(`${result.error}。已复制草稿并打开创作页。`);
        })();
      });
    },
  });

  plugin.addCommand({
    id: PUBLISHED_COMMAND_ID,
    name: COPY.commands.markPublished(),
    callback: () => {
      void chooseOutboxTarget(plugin, (slug, platform, ws) => {
        void markPublished(plugin.app.vault, slug, platform, ws.outboxDir).then(
          () => {
            new Notice(`已标记发布 ${slug} / ${platformLabel(platform)}`);
          },
          (err: unknown) => {
            const message = err instanceof Error ? err.message : "标记发布失败";
            new Notice(message);
          },
        );
      });
    },
  });
}

async function checkIngestRequirement(plugin: Plugin, file: TFile, ws: WorkspaceSettings): Promise<boolean> {
  if (!ws.enableIngest || !ws.requireIngest) return true;
  const found = await findIngestedRawPath(plugin.app.vault, file.path, {
    rawSourcesDir: ws.rawSourcesDir,
    wikiDir: ws.wikiDir,
    domains: ws.domains.map((d) => d.id),
  });
  if (!found) {
    new Notice("请先入库当前笔记");
    return false;
  }
  return true;
}

/** Active note → outbox slug, creating the outbox when it does not exist yet. */
async function prepareActiveOutbox(
  plugin: Plugin,
  ws: WorkspaceSettings,
): Promise<{ slug: string; notes: string[]; platforms: readonly Platform[] } | null> {
  const file = plugin.app.workspace.getActiveFile();
  const blocked = ingestBlockedReason(file);
  if (blocked || !file) {
    new Notice(blocked ?? "没有打开的笔记");
    return null;
  }
  if (!(await checkIngestRequirement(plugin, file, ws))) return null;
  let slug: string;
  try {
    slug = slugFromBasename(file.basename);
  } catch (err) {
    const message = err instanceof Error ? err.message : "创建分发任务失败";
    new Notice(message);
    return null;
  }
  try {
    const platforms = await accessiblePlatforms(plugin);
    const { notes } = await createOutboxFromNote(plugin.app.vault, file, {}, ws.outboxDir, platforms, true);
    return { slug, notes, platforms };
  } catch (err) {
    new Notice(err instanceof Error ? err.message : "创建分发任务失败");
    return null;
  }
}

export function registerDistributeCommand(
  plugin: Plugin,
  endpoint: () => Promise<BridgeEndpoint | null>,
): void {
  plugin.addCommand({
    id: DISTRIBUTE_COMMAND_ID,
    name: COPY.commands.distribute(),
    callback: () => distributeActiveNote(plugin, endpoint),
  });
}

export function registerStatusViewCommand(plugin: Plugin): void {
  plugin.addCommand({
    id: STATUS_VIEW_COMMAND_ID,
    name: COPY.commands.viewStatus(),
    callback: () => {
      void (async () => {
        const ws = await loadWorkspace(plugin);
        const slugs = listOutboxSlugs(
          plugin.app.vault.getFiles().map((file) => file.path),
          ws.outboxDir,
        );
        if (slugs.length === 0) {
          new Notice("没有分发任务");
          return;
        }
        new SlugSuggestModal(plugin.app, slugs, (slug) => {
          void (async () => {
            try {
              const status = await readStatus(plugin.app.vault, slug, ws.outboxDir);
              const errors = await readErrors(plugin.app.vault, slug, ws.outboxDir);
              const lines = statusLines(status);
              for (const [key, reason] of Object.entries(errors)) {
                lines.push(`${STATUS_KEY_LABELS[key] ?? key} 失败原因：${reason}`);
              }
              new Notice(`${slug}\n${lines.join("\n")}`);
            } catch (err) {
              const message = err instanceof Error ? err.message : "读取分发状态失败";
              new Notice(message);
            }
          })();
        }).open();
      })();
    },
  });
}

async function distributeActiveNote(
  plugin: Plugin,
  endpoint: () => Promise<BridgeEndpoint | null>,
): Promise<void> {
  const ws = await loadWorkspace(plugin);
  const prepared = await prepareActiveOutbox(plugin, ws);
  if (!prepared) return;
  const { slug, notes: shapingNotes } = prepared;
  let target: BridgeEndpoint | null;
  try {
    target = await endpoint();
  } catch (err) {
    const message = err instanceof Error ? err.message : "桥未启动";
    new Notice(message);
    return;
  }
  if (!target) {
    new Notice("桥未启动");
    return;
  }
  const fillable: Platform[] = [];
  const pushNotes: string[] = [];
  const existing = await readStatus(plugin.app.vault, slug, ws.outboxDir);
  for (const key of prepared.platforms) {
    if (["queued", "filled", "saved", "published", "needs_review"].includes(existing[key] ?? "")) {
      pushNotes.push(platformLabel(key) + "：已跳过，请在发布中心单独勾选需要重新填入的平台");
      continue;
    }
    try {
      await pushDraft(plugin.app.vault, slug, key, target, false, notes => pushNotes.push(...notes), ws.outboxDir);
      fillable.push(key);
    } catch (err) {
      pushNotes.push(platformLabel(key) + "：" + String(err));
    }
  }
  if (!fillable.length) {
    new Notice(pushNotes.join("\n"));
    return;
  }
  const labels = fillable.map((key) => platformLabel(key)).join("、");
  new Notice(`已加入浏览器队列 ${slug}（${labels}）。在扩展中点「拉取并填入」。`);
  const allNotes = [...shapingNotes];
  for (const note of pushNotes) {
    if (!allNotes.includes(note)) allNotes.push(note);
  }
  if (allNotes.length > 0) {
    new Notice(allNotes.join("\n"));
  }
}

/** Confirm copy for 一键发布. Pure so the wording stays testable. */
export function publishConfirmText(slug: string, autoPlatforms: Platform[], fillPlatforms: Platform[]): string {
  const label = (platform: Platform) => PLATFORM_CHOICES.find((choice) => choice.id === platform)?.label ?? platform;
  const auto = autoPlatforms.map(label).join("、") || "无";
  const fill = fillPlatforms.map(label).join("、") || "无";
  return [`将处理「${slug}」：`, `自动发布：${auto}`, `仅填入草稿：${fill}`, "发布后无法撤回，确认继续？"].join("\n");
}

export class PublishConfirmModal extends Modal {
  constructor(
    app: App,
    private readonly message: string,
    private readonly onConfirm: () => void | Promise<void>,
  ) {
    super(app);
  }

  onOpen(): void {
    this.setTitle("一键发布");
    const { contentEl } = this;
    contentEl.empty();
    for (const line of this.message.split("\n")) {
      contentEl.createEl("p", { text: line });
    }
    const buttons = contentEl.createDiv({ cls: "luo-publish-confirm-buttons" });
    buttons.createEl("button", { text: "取消" }).addEventListener("click", () => this.close());
    buttons.createEl("button", { text: "确认发布", cls: "mod-warning" }).addEventListener("click", () => {void this.confirm().catch((e:unknown)=>new Notice(String(e)));});
  }

  onClose(): void {
    this.contentEl.empty();
  }

  confirm(): Promise<void> {
    this.close();
    return Promise.resolve(this.onConfirm());
  }
}

export function registerPublishAllCommand(
  plugin: Plugin,
  endpoint: () => Promise<BridgeEndpoint | null>,
  autoPublishOf: () => AutoPublishSettings | Promise<AutoPublishSettings>,
): void {
  plugin.addCommand({
    id: PUBLISH_ALL_COMMAND_ID,
    name: COPY.commands.publishAll(),
    callback: () => publishActiveNote(plugin, endpoint, autoPublishOf),
  });
}

async function publishActiveNote(
  plugin: Plugin,
  endpoint: () => Promise<BridgeEndpoint | null>,
  autoPublishOf: () => AutoPublishSettings | Promise<AutoPublishSettings>,
): Promise<void> {
  const file = plugin.app.workspace.getActiveFile();
  const blocked = ingestBlockedReason(file);
  if (blocked || !file) {
    new Notice(blocked ?? "没有打开的笔记");
    return;
  }
  const ws = await loadWorkspace(plugin);
  if (!(await checkIngestRequirement(plugin, file, ws))) return;
  let slug: string;
  try {
    slug = slugFromBasename(file.basename);
  } catch (err) {
    const message = err instanceof Error ? err.message : "创建分发任务失败";
    new Notice(message);
    return;
  }
  const allowed = await accessiblePlatforms(plugin);
  const autoPlatforms = autoPublishPlatforms(await autoPublishOf()).filter(p => allowed.includes(p));
  // With no auto-publish platform enabled, stop before creating any task files.
  if (autoPlatforms.length === 0) {
    new Notice("尚未开启自动发布。请在插件设置里打开「自动发布总开关」并勾选平台。");
    return;
  }
  const shapingNotes: string[] = [];
  try {
    const created = await createOutboxFromNote(plugin.app.vault, file, {}, ws.outboxDir, allowed, true);
    shapingNotes.push(...created.notes);
  } catch (err) {
    new Notice(err instanceof Error ? err.message : "创建分发任务失败");
    return;
  }
  let target: BridgeEndpoint | null;
  try {
    target = await endpoint();
  } catch (err) {
    const message = err instanceof Error ? err.message : "桥未启动";
    new Notice(message);
    return;
  }
  if (!target) {
    new Notice("桥未启动");
    return;
  }
  const bridge: BridgeEndpoint = target;
  const allFillable = [...allowed];
  const fillPlatforms = allFillable.filter((key) => !autoPlatforms.includes(key));
  new PublishConfirmModal(plugin.app, publishConfirmText(slug, autoPlatforms, fillPlatforms), async () => {
    const pushNotes: string[] = [];
    const queued: Platform[] = [];
    for (const platform of allFillable) {
      try {
        await pushDraft(
          plugin.app.vault,
          slug,
          platform,
          bridge,
          autoPlatforms.includes(platform),
          (collected) => pushNotes.push(...collected),
          ws.outboxDir,
        );
        queued.push(platform);
      } catch (err) {
        pushNotes.push(platformLabel(platform) + "：" + String(err));
      }
    }
    if (!queued.length) {
      new Notice(pushNotes.join("\n"));
      return;
    }
    const labels = queued.map(platformLabel).join("、");
    const autoLabels = queued.filter(p => autoPlatforms.includes(p)).map(platformLabel).join("、");
    const tail = autoLabels ? `${autoLabels} 将由扩展自动发布，其余仅填入草稿。` : "其余仅填入草稿。";
    new Notice(`已加入浏览器队列 ${slug}（${labels}）。${tail}`);
    const allNotes = [...shapingNotes];
    for (const note of pushNotes) {
      if (!allNotes.includes(note)) allNotes.push(note);
    }
    if (allNotes.length > 0) {
      new Notice(allNotes.join("\n"));
    }
  }).open();
}

export function registerIngestCommand(plugin: Plugin): void {
  plugin.addCommand({
    id: INGEST_COMMAND_ID,
    name: COPY.commands.ingest(),
    callback: () => {
      const file = plugin.app.workspace.getActiveFile();
      const blocked = ingestBlockedReason(file);
      if (blocked || !file) {
        new Notice(blocked ?? "没有打开的笔记");
        return;
      }
      void (async () => {
        const ws = await loadWorkspace(plugin);
        if (!ws.enableIngest) {
          new Notice("知识库归档（入库）当前未启用。你可以直接使用「一键分发」，或在插件设置里开启知识库归档。");
          return;
        }
        new DomainSuggestModal(plugin.app, ws.domains, (domain) => {
          void runIngest(plugin.app.vault, file, domain, {
            rawSourcesDir: ws.rawSourcesDir,
            wikiDir: ws.wikiDir,
          }).then(
            () => {
              new Notice(`已入库 ${file.basename}`);
            },
            (err: unknown) => {
              const message = err instanceof Error ? err.message : "入库失败";
              new Notice(message);
            },
          );
        }).open();
      })();
    },
  });
}
