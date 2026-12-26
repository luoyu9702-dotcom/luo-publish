import {AccessOverview} from "./subscription/overview";
import {brandLine} from "./brand";
import { Notice, PluginSettingTab, Setting, type App, type Plugin } from "obsidian";
import { COPY, tr } from "./i18n";
import {
  ACCOUNT_FIELDS,
  bridgeListenLabel,
  formatDomainsSpec,
  loadAccounts,
  loadAutoPublish,
  loadBridgePort,
  loadWorkspace,
  parseDomainsSpec,
  saveAccounts,
  saveAutoPublish,
  saveBridgePort,
  saveWorkspace,
  type AccountSettings,
  type AutoPublishSettings,
  type WorkspaceSettings,
} from "./settings";
import { PLATFORM_META } from "./platforms";
import {
  activateSubscription,
  DEFAULT_SUBSCRIPTION_API,
  PRICING_URL,
  readStoredSubscription,
  refreshSubscriptionIfStale,
  resolveAccessFromData,
  saveSubscriptionApiBase,
  startOptInTrial,
  syncCloudSelectorRules,
} from "./subscription/client";

export type SettingTabCallbacks = {
  openWizard?: () => void;
  copyToken?: () => Promise<void>;
  openExternal?: (url: string) => void;
  onSubscriptionChanged?: () => void;
};

export class AccountSettingTab extends PluginSettingTab {
  private renderSeq = 0;
  private planOnly = false;
  showSubscription() { this.planOnly=true; void this.render(); }
  hide(){this.planOnly=false; this.renderSeq++;}

  constructor(
    app: App,
    private readonly host: Plugin,
    private readonly listenPort: () => number | null = () => null,
    private readonly actions: SettingTabCallbacks = {},
  ) {
    super(app, host);
  }

  // Obsidian 1.13+ indexes these actions. Older desktop versions use display().
  getSettingDefinitions() {
    return [
      {name:COPY.settings.subHeading(),aliases:["Pro","License","订阅","授权"],action:()=>this.showSubscription()},
      {name:COPY.settings.onboardingName(),aliases:["Bridge","配对"],action:()=>this.actions.openWizard?.()},
    ];
  }
  display(): void {
    void this.render();
  }

  /**
   * Load all persisted settings before touching the DOM, and guard with a
   * sequence counter so overlapping refreshes never interleave sections.
   */
  async render(): Promise<void> {
    const seq = ++this.renderSeq;
    const [accounts, autoSettings, bridgePort, workspace, rawData] = await Promise.all([
      loadAccounts(this.host),
      loadAutoPublish(this.host),
      loadBridgePort(this.host),
      loadWorkspace(this.host),
      this.host.loadData() as Promise<unknown>,
    ]);
    if (seq !== this.renderSeq) return;

    const { containerEl } = this;
    containerEl.empty();
    containerEl.setAttr("data-gz-settings","true");
    const top=brandLine(containerEl,this.planOnly?tr("稿舟订阅中心","稿舟 · Plan"):tr("稿舟设置","稿舟 · Settings"));
    const next=top.createEl("button",{cls:"gz-link",text:this.planOnly?tr("返回设置","Settings"):tr("订阅中心","Plan")});
    next.addEventListener("click",()=>{this.planOnly=!this.planOnly;void this.render()});
    if(this.planOnly){this.drawSubscriptionSection(containerEl,rawData);return;}

    if (this.actions.openWizard) {
      const openWizard = this.actions.openWizard;
      new Setting(containerEl)
        .setName(COPY.settings.onboardingName())
        .setDesc(COPY.settings.onboardingDesc())
        .addButton((btn) => {
          btn.setButtonText(COPY.settings.onboardingBtn()).setCta().onClick(openWizard);
        });
    }

    const port = this.listenPort();
    const address = port ? bridgeListenLabel(port) : COPY.settings.bridgeStopped();
    const bridgeSetting = new Setting(containerEl)
      .setName(COPY.settings.bridgeAddressName())
      .setDesc(COPY.settings.bridgeAddressDesc())
      .addText((text) => {
        text.setValue(address);
        text.setDisabled(true);
        text.inputEl.readOnly = true;
      });
    if (this.actions.copyToken) {
      const copyToken = this.actions.copyToken;
      bridgeSetting.addButton((btn) => {
        btn.setButtonText(COPY.settings.copyTokenBtn()).onClick(() => {
          void copyToken();
        });
      });
    }

    new Setting(containerEl)
      .setName(COPY.settings.preferredPortName())
      .setDesc(COPY.settings.preferredPortDesc())
      .addText((text) => {
        text.setValue(String(bridgePort)).onChange((value) => {
          const parsed = Number(value.trim());
          if (Number.isInteger(parsed) && parsed >= 1024 && parsed <= 65535) {
            void saveBridgePort(this.host, parsed);
          }
        });
      });

    this.drawWorkspaceSection(containerEl, workspace);
    this.drawAccountSection(containerEl, accounts);
    this.drawAutoPublishSection(containerEl, autoSettings);
    this.drawSubscriptionSection(containerEl, rawData);
  }

  private drawWorkspaceSection(containerEl: HTMLElement, workspace: WorkspaceSettings): void {
    new Setting(containerEl)
      .setName(COPY.settings.workspaceHeading())
      .setDesc(COPY.settings.workspaceDesc())
      .setHeading();

    new Setting(containerEl)
      .setName(COPY.settings.outboxDirName())
      .setDesc(COPY.settings.outboxDirDesc())
      .addText((text) => {
        text.setValue(workspace.outboxDir).onChange((value) => {
          void saveWorkspace(this.host, { outboxDir: value });
        });
      });

    new Setting(containerEl)
      .setName(COPY.settings.enableIngestName())
      .setDesc(COPY.settings.enableIngestDesc())
      .addToggle((toggle) => {
        toggle.setValue(workspace.enableIngest).onChange((value) => {
          void saveWorkspace(this.host, {
            enableIngest: value,
            requireIngest: value ? workspace.requireIngest : false,
          }).then(() => this.render());
        });
      });

    if (!workspace.enableIngest) return;

    new Setting(containerEl)
      .setName(COPY.settings.requireIngestName())
      .setDesc(COPY.settings.requireIngestDesc())
      .addToggle((toggle) => {
        toggle.setValue(workspace.requireIngest).onChange((value) => {
          void saveWorkspace(this.host, { requireIngest: value });
        });
      });

    new Setting(containerEl)
      .setName(COPY.settings.rawDirName())
      .setDesc(COPY.settings.rawDirDesc())
      .addText((text) => {
        text.setValue(workspace.rawSourcesDir).onChange((value) => {
          void saveWorkspace(this.host, { rawSourcesDir: value });
        });
      });

    new Setting(containerEl)
      .setName(COPY.settings.wikiDirName())
      .setDesc(COPY.settings.wikiDirDesc())
      .addText((text) => {
        text.setValue(workspace.wikiDir).onChange((value) => {
          void saveWorkspace(this.host, { wikiDir: value });
        });
      });

    new Setting(containerEl)
      .setName(COPY.settings.domainsName())
      .setDesc(COPY.settings.domainsDesc())
      .addText((text) => {
        text.setValue(formatDomainsSpec(workspace.domains)).onChange((value) => {
          void saveWorkspace(this.host, { domains: parseDomainsSpec(value) });
        });
      });
  }

  private drawAccountSection(containerEl: HTMLElement, accounts: AccountSettings): void {
    new Setting(containerEl)
      .setName(COPY.settings.accountsHeading())
      .setDesc(COPY.settings.accountsDesc())
      .setHeading();

    for (const field of ACCOUNT_FIELDS) {
      new Setting(containerEl).setName(field.label).addText((text) => {
        text.setValue(accounts[field.id] ?? "").onChange((value) => {
          const trimmed = value.trim();
          if (trimmed) accounts[field.id] = trimmed;
          else delete accounts[field.id];
          void saveAccounts(this.host, accounts);
        });
      });
    }
  }

  private drawAutoPublishSection(containerEl: HTMLElement, settings: AutoPublishSettings): void {
    new Setting(containerEl)
      .setName(COPY.settings.autoPublishHeading())
      .setDesc(COPY.settings.autoPublishDesc())
      .setHeading();

    new Setting(containerEl)
      .setName(COPY.settings.autoPublishMasterName())
      .setDesc(settings.enabled ? COPY.settings.autoPublishMasterOn() : COPY.settings.autoPublishMasterOff())
      .addToggle((toggle) => {
        toggle.setValue(settings.enabled).onChange((value) => {
          settings.enabled = value;
          void saveAutoPublish(this.host, settings).then(() => this.render());
        });
      });

    const autoFields = PLATFORM_META.filter((meta) => meta.autoPublishable);
    for (const field of autoFields) {
      new Setting(containerEl)
        .setName(field.label)
        .setDesc(settings.enabled ? COPY.settings.autoPublishItemOn() : COPY.settings.autoPublishItemLocked())
        .addToggle((toggle) => {
          toggle
            .setValue(settings.platforms[field.id])
            .setDisabled(!settings.enabled)
            .onChange((value) => {
              settings.platforms[field.id] = value;
              void saveAutoPublish(this.host, settings);
            });
        });
    }

    const fillOnlyLabels = PLATFORM_META.filter((meta) => !meta.autoPublishable)
      .map((meta) => meta.label)
      .join(COPY.settings.fillOnlyNote("").includes("draft-only") ? ", " : "、");
    containerEl.createEl("p", {
      text: COPY.settings.fillOnlyNote(fillOnlyLabels),
    });
  }

  private drawSubscriptionSection(containerEl: HTMLElement, rawData: unknown): void {
    const stored = readStoredSubscription(rawData);
    const access = resolveAccessFromData(rawData);

    new Setting(containerEl)
      .setName(COPY.settings.subHeading())
      .setDesc(COPY.settings.subDesc())
      .setHeading();

    const panel=containerEl.createDiv({cls:"gz-plan-panel"});
    const planTitle=access.source==="trial"?tr("Pro 试用","Pro trial"):access.source==="subscription"?"Pro":tr("免费版","Free");
    panel.createSpan({text:planTitle,cls:"gz-plan-name"});
    panel.createSpan({text:access.source==="trial"?tr("还剩 "+access.remainingTrialDays+" 天",access.remainingTrialDays+" days left"):access.source==="subscription"?tr("订阅有效","Active"):tr("永久免费","No expiry"),cls:"gz-plan-tag"});
    panel.createDiv({text:access.tier==="pro"?tr("10 个平台 · 全部卡片和公众号主题","10 platforms and all themes"):tr("6 个平台 · 小红书基础卡片 · 公众号 HTML 导出","6 platforms, basic cards and WeChat HTML export"),cls:"gz-plan-perks"});
    const statusDesc =
      access.source === "subscription"
        ? tr(
            `已订阅 Pro（${access.plan}），到期：${access.periodEnd ? access.periodEnd.slice(0, 10) : "永久"}，离线宽限至 ${new Date(access.ticketExp).toLocaleString()}。`,
            `Active Pro (${access.plan}), renews/ends: ${access.periodEnd ? access.periodEnd.slice(0, 10) : "lifetime"}, offline grace until ${access.ticketExp.slice(0, 10)}.`,
          )
        : access.source === "trial"
          ? tr(
              `Pro 免费试用中，剩余 ${access.remainingTrialDays} 天。`,
              `Pro trial active (${access.remainingTrialDays} days remaining).`,
            )
          : tr("当前为免费版（6 个核心平台永久免费）。", "Currently on Free plan (6 core platforms free forever).");

    const statusSetting = new Setting(containerEl)
      .setName(COPY.settings.subStatusName())
      .setDesc(statusDesc);

    if (access.tier === "free" && !stored.trialStartedAt) {
      statusSetting.addButton((btn) => {
        btn.setButtonText(COPY.settings.subStartTrialBtn()).onClick(() => {
          void startOptInTrial(this.host).then(() => {
            new Notice(tr("已开启 7 天 Pro 全功能试用", "Started 7-day Pro trial"));
            this.actions.onSubscriptionChanged?.();
            void this.render();
          });
        });
      });
    }

    if (stored.ticket) {
      statusSetting.addButton((btn) => {
        btn.setButtonText(COPY.settings.subSyncRulesBtn()).onClick(() => {
          void syncCloudSelectorRules(this.host).then((res) => {
            if (res.ok) {
              new Notice(tr(`已同步云端平台规则 v${res.version}`, `Synced cloud selector rules v${res.version}`));
              this.actions.onSubscriptionChanged?.();
            } else {
              new Notice(res.error);
            }
          });
        });
      });
    }

    const openUrl = this.actions.openExternal ?? ((url: string) => window.open(url, "_blank"));
    new Setting(containerEl).setName(tr("订单与授权","Orders and access"))
      .setDesc(tr("月付 ¥9.90，买断 ¥128。支付待开通，试用期满不扣款。","CNY 9.90 monthly or CNY 128 lifetime. Checkout pending. No automatic billing."))
      .addButton(b=>b.setButtonText(COPY.settings.subPricingBtn()).onClick(()=>openUrl(PRICING_URL)))
      .addButton(b=>b.setButtonText(tr("查看授权","View access")).onClick(()=>new AccessOverview(this.app,rawData).open()));
    const details=containerEl.createEl("details",{cls:"gz-advanced"});
    details.createEl("summary",{text:tr("高级 · 自托管授权与规则","Advanced · Self-hosted licensing")});
    if(stored.licenseKey) details.setAttr("open","true");
    containerEl=details;
    let keyInput = stored.licenseKey ?? "";
    const keySetting = new Setting(containerEl)
      .setName(COPY.settings.subKeyName())
      .setDesc(COPY.settings.subKeyDesc())
      .addText((text) => {
        text.inputEl.type = "password";
        text
          .setPlaceholder("LP-XXXX-XXXX")
          .setValue(keyInput)
          .onChange((val) => {
            keyInput = val;
          });
      })
      .addButton((btn) => {
        btn
          .setButtonText(COPY.settings.subActivateBtn())
          .setCta()
          .onClick(() => {
            void activateSubscription(this.host, keyInput).then((res) => {
              if (res.ok) {
                new Notice(tr("Pro 订阅已激活！", "Pro subscription activated!"));
                this.actions.onSubscriptionChanged?.();
                void this.render();
              } else {
                new Notice(res.error);
              }
            });
          });
      });

    if (stored.licenseKey) {
      keySetting.addButton((btn) => {
        btn.setButtonText(COPY.settings.subRefreshBtn()).onClick(() => {
          void refreshSubscriptionIfStale(this.host, { force: true }).then((res) => {
            new Notice(
              res.downgraded
                ? tr("订阅已过期或取消，已平滑切回免费版", "Subscription expired; switched smoothly back to Free")
                : tr("订阅状态已刷新", "Subscription status refreshed"),
            );
            this.actions.onSubscriptionChanged?.();
            void this.render();
          });
        });
      });
    }

    new Setting(containerEl)
      .setName(COPY.settings.subApiName())
      .setDesc(COPY.settings.subApiDesc())
      .addText((text) => {
        text.setValue(stored.apiBase ?? DEFAULT_SUBSCRIPTION_API).onChange((val) => {
          void saveSubscriptionApiBase(this.host, val);
        });
      });

  }
}
