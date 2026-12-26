import { BOAT_ICON, BOAT_SVG } from "./brand";
import { join } from "path";
import { addIcon, Notice, Plugin } from "obsidian";
import {
  ensureBridgeToken,
  regenerateBridgeToken,
  startBridge,
  type BridgeHandle,
  type SecretStoreLike,
  type TokenStore,
} from "./bridge-server";
import {
  registerDistributeCommand,
  registerFallbackCommand,
  registerIngestCommand,
  registerOutboxCommand,
  registerPublishAllCommand,
  registerStatusCommands,
  registerStatusViewCommand,
} from "./commands";
import { copyAndOpenDraft } from "./fallback";
import { COPY, tr } from "./i18n";
import type { Platform } from "./outbox";
import { queueFilePath } from "./queue-store";
import { applyFillReport } from "./status";
import { loadAutoPublish, loadBridgePort, loadWorkspace } from "./settings";
import { AccountSettingTab } from "./settings-tab";
import { registerPreviewCommand } from "./preview";
import { PUBLISH_CENTER_VIEW_TYPE, PublishCenterView } from "./publish-center-view";
import { readStoredSubscription, refreshSubscriptionIfStale } from "./subscription/client";
import { registerSetupWizardCommand, SetupWizardModal, type WizardDeps } from "./wizard";

type ElectronDesktopModule = {
  clipboard: { writeText(value: string): void };
  shell: { openExternal(target: string): void };
};

/**
 * Desktop-only Electron fallback (`isDesktopOnly: true` in manifest.json).
 * Used only when the Web Clipboard API or `window.open` is blocked inside Obsidian's renderer.
 */
function loadElectronDesktop(): ElectronDesktopModule {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- Load the desktop shell only when the browser API is unavailable.
  return require("electron") as ElectronDesktopModule;
}

function bridgeQueuePath(plugin: Plugin): string {
  const adapter = plugin.app.vault.adapter as { getBasePath?: () => string };
  const base = typeof adapter.getBasePath === "function" ? adapter.getBasePath() : "";
  const configDir = plugin.app.vault.configDir || ".obsidian";
  const pluginDir = plugin.manifest.dir ?? join(configDir, "plugins", plugin.manifest.id);
  return queueFilePath(base ? join(base, pluginDir) : pluginDir);
}

async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    return;
  } catch {
    loadElectronDesktop().clipboard.writeText(text);
  }
}

function openComposeUrl(url: string): void {
  try {
    const opened = window.open(url, "_blank");
    if (opened) return;
  } catch {
    // Fall back to Electron shell when window.open throws.
  }
  loadElectronDesktop().shell.openExternal(url);
}

export default class LuoPublishPlugin extends Plugin {
  private bridge: BridgeHandle | null = null;
  private statusBarEl: HTMLElement | null = null;
  private cachedRules: unknown = null;

  private tokenStore(): TokenStore {
    const appWithSecrets = this.app as unknown as { secretStorage?: SecretStoreLike };
    return {
      loadData: () => this.loadData(),
      saveData: (data: unknown) => this.saveData(data),
      secretStorage: appWithSecrets.secretStorage ?? null,
    };
  }

  async onload() {
    addIcon(BOAT_ICON, BOAT_SVG);
    const endpoint = async () => {
      if (!this.bridge) return null;
      const token = await ensureBridgeToken(this.tokenStore());
      return { port: this.bridge.port, token };
    };
    const wizardDeps: WizardDeps = {
      endpoint,
      listenPort: () => this.bridge?.port ?? null,
      copyToken: () => this.copyPairingToken(),
      openExternal: openComposeUrl,
    };

    const refreshCachedRules = async () => {
      const stored = readStoredSubscription(await this.loadData());
      this.cachedRules = stored.cachedRules ?? null;
    };
    await refreshCachedRules();
    // Silent 24h refresh only runs when the user explicitly saved a subscription license key.
    void refreshSubscriptionIfStale(this).then(() => refreshCachedRules()).catch(() => {});

    const refreshPublishCenters = () => {
      for (const leaf of this.app.workspace.getLeavesOfType(PUBLISH_CENTER_VIEW_TYPE)) {
        const view = leaf.view;
        if (view instanceof PublishCenterView) void view.render();
      }
    };

    this.registerView(
      PUBLISH_CENTER_VIEW_TYPE,
      (leaf) =>
        new PublishCenterView(leaf, {
          store: this,
          endpoint,
          openSettings: () => {
            const setting = (this.app as unknown as { setting?: { open(): void; openTabById(id: string): void } }).setting;
            setting?.open();
            setting?.openTabById(this.manifest.id);
            preferences.showSubscription();
          },
          copyText,
        }),
    );

    const openPublishCenter = () => {
      void this.activatePublishCenter();
    };
    this.addRibbonIcon(BOAT_ICON, COPY.commands.publishCenter(), openPublishCenter);
    this.addCommand({
      id: "open-publish-center",
      name: COPY.commands.publishCenter(),
      callback: openPublishCenter,
    });
    // Clicking a control in the sidebar must not replace it between mousedown and click.
    this.registerEvent(this.app.workspace.on("active-leaf-change", leaf => {
      if(leaf?.view.getViewType() !== PUBLISH_CENTER_VIEW_TYPE) refreshPublishCenters();
    }));

    registerIngestCommand(this);
    registerOutboxCommand(this);
    registerSetupWizardCommand(this, wizardDeps);
    const preferences = new AccountSettingTab(this.app, this, () => this.bridge?.port ?? null, {
        openWizard: () => new SetupWizardModal(this.app, wizardDeps).open(),
        copyToken: () => this.copyPairingToken(),
        openExternal: openComposeUrl,
        onSubscriptionChanged: () => {
          void refreshCachedRules();
          refreshPublishCenters();
        },
      });
    this.addSettingTab(preferences);
    this.statusBarEl = this.addStatusBarItem();
    this.statusBarEl.setText("稿舟: starting…");

    try {
      const [token, preferredPort] = await Promise.all([
        ensureBridgeToken(this.tokenStore()),
        loadBridgePort(this),
      ]);
      const bridge = await startBridge(token, bridgeQueuePath(this), {
        preferredPort,
        getRules: () => this.cachedRules,
        onReport: (report) => {
          return loadWorkspace(this)
            .then((ws) => applyFillReport(this.app.vault, report, ws.outboxDir))
            .then(() => refreshPublishCenters())
            .catch((err: unknown) => {
              const message = err instanceof Error ? err.message : tr("状态回流失败", "Failed to apply status report");
              new Notice(`${tr("状态回流失败", "Status report failed")}: ${message}`);
              throw err;
            });
        },
      });
      this.bridge = bridge;
      this.statusBarEl.setText(`稿舟 v${this.manifest.version}: 127.0.0.1:${bridge.port}`);
      this.statusBarEl.setAttr(
        "title",
        tr(
          "本地草稿桥已启动。点击打开配对向导。",
          "Local draft bridge is running. Click to open setup wizard.",
        ),
      );
      this.statusBarEl.addEventListener("click", () => {
        new SetupWizardModal(this.app, wizardDeps).open();
      });
      this.addCommand({
        id: "copy-pairing-token",
        name: COPY.commands.copyToken(),
        callback: () => {
          void this.copyPairingToken();
        },
      });
      this.addCommand({
        id: "regenerate-pairing-token",
        name: COPY.commands.regenerateToken(),
        callback: () => {
          void this.rotatePairingToken();
        },
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : tr("桥启动失败", "Bridge startup failed");
      this.statusBarEl.setText("稿舟: offline");
      new Notice(`${tr("桥启动失败", "Bridge startup failed")}: ${message}`);
    }

    const copyOpen = async (slug: string, platform: Platform, outboxDir?: string): Promise<void> => {
      const dir = outboxDir ?? (await loadWorkspace(this)).outboxDir;
      await copyAndOpenDraft(this.app.vault, slug, platform, { copy: copyText, open: openComposeUrl }, dir);
    };
    registerFallbackCommand(this, copyOpen);
    registerStatusCommands(this, endpoint, copyOpen);
    registerDistributeCommand(this, endpoint);
    registerPublishAllCommand(this, endpoint, () => loadAutoPublish(this));
    registerStatusViewCommand(this);
    registerPreviewCommand(this);
  }

  onunload() {
    void this.bridge?.stop();
    this.bridge = null;
  }

  private async activatePublishCenter(): Promise<void> {
    const existing = this.app.workspace.getLeavesOfType(PUBLISH_CENTER_VIEW_TYPE);
    let leaf = existing[0] ?? null;
    if (!leaf) {
      leaf = this.app.workspace.getRightLeaf(false);
      if (leaf) {
        await leaf.setViewState({ type: PUBLISH_CENTER_VIEW_TYPE, active: true });
      }
    }
    if (leaf) await this.app.workspace.revealLeaf(leaf);
  }

  private async copyPairingToken(): Promise<void> {
    try {
      const token = await ensureBridgeToken(this.tokenStore());
      await copyText(token);
      new Notice(tr("已复制配对令牌", "Copied pairing token to clipboard"));
    } catch (err) {
      const message = err instanceof Error ? err.message : tr("复制失败", "Copy failed");
      new Notice(`${tr("复制配对令牌失败", "Failed to copy pairing token")}: ${message}`);
    }
  }

  private async rotatePairingToken(): Promise<void> {
    const token = await regenerateBridgeToken(this.tokenStore());
    this.bridge?.setToken(token);
    new Notice(tr("已重新生成配对令牌", "Regenerated pairing token"));
  }
}
