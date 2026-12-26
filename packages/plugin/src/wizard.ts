import { Modal, Notice, requestUrl, Setting, type App, type Plugin } from "obsidian";
import { BRIDGE_PROTOCOL_VERSION } from "./bridge-server";
import { COPY } from "./i18n";
import { bridgeListenLabel } from "./settings";
import type { BridgeEndpoint } from "./status";

export const SETUP_WIZARD_COMMAND_ID = "open-setup-wizard";
export const EXTENSION_RELEASE_URL = "https://github.com/luoyu9702-dotcom/luo-publish/releases/latest";

export type WizardDeps = {
  endpoint: () => Promise<BridgeEndpoint | null>;
  listenPort: () => number | null;
  copyToken: () => Promise<void>;
  openExternal: (url: string) => void;
};

export type BridgeSelfTestResult =
  | { ok: true; port: number; protocolVersion: number }
  | { ok: false; reason: string };

/** Loopback handshake probe against the active plugin bridge using Obsidian requestUrl. */
export async function probeLocalBridge(endpoint: BridgeEndpoint | null): Promise<BridgeSelfTestResult> {
  if (!endpoint) return { ok: false, reason: COPY.wizard.testOffline() };
  try {
    const res = await requestUrl({
      url: `http://127.0.0.1:${endpoint.port}/pair`,
      method: "POST",
      contentType: "application/json",
      body: JSON.stringify({ token: endpoint.token }),
      throw: false,
    });
    const body = res.json && typeof res.json === "object" ? (res.json as Record<string, unknown>) : {};
    if (res.status === 200 && body.ok === true && typeof body.port === "number") {
      const protocolVersion =
        typeof body.protocolVersion === "number" ? body.protocolVersion : BRIDGE_PROTOCOL_VERSION;
      return { ok: true, port: body.port, protocolVersion };
    }
    const reason = typeof body.error === "string" ? body.error : `HTTP ${res.status}`;
    return { ok: false, reason };
  } catch (err) {
    return { ok: false, reason: err instanceof Error ? err.message : "connection failed" };
  }
}

export class SetupWizardModal extends Modal {
  public statusEl: HTMLElement | null = null;

  constructor(
    app: App,
    private readonly deps: WizardDeps,
  ) {
    super(app);
  }

  onOpen(): void {
    this.setTitle(COPY.wizard.title());
    const { contentEl } = this;
    contentEl.empty();

    contentEl.createEl("p", { text: COPY.wizard.intro() });

    new Setting(contentEl)
      .setName(COPY.wizard.step1Title())
      .setDesc(COPY.wizard.step1Desc())
      .addButton((btn) => {
        btn.setButtonText(COPY.wizard.openReleaseBtn()).onClick(() => {
          this.deps.openExternal(EXTENSION_RELEASE_URL);
        });
      });

    const addr = bridgeListenLabel(this.deps.listenPort());
    new Setting(contentEl)
      .setName(COPY.wizard.step2Title())
      .setDesc(COPY.wizard.step2Desc(addr))
      .addButton((btn) => {
        btn
          .setButtonText(COPY.wizard.copyTokenBtn())
          .setCta()
          .onClick(() => {
            void this.deps.copyToken();
          });
      });

    new Setting(contentEl)
      .setName(COPY.wizard.step3Title())
      .setDesc(COPY.wizard.step3Desc())
      .addButton((btn) => {
        btn.setButtonText(COPY.wizard.testBtn()).onClick(() => {
          void this.runSelfTest();
        });
      });

    this.statusEl = contentEl.createEl("p", { text: "" });

    const footer = contentEl.createDiv({ cls: "luo-publish-confirm-buttons" });
    footer.createEl("button", { text: COPY.wizard.closeBtn() }).addEventListener("click", () => this.close());
  }

  async runSelfTest(): Promise<BridgeSelfTestResult> {
    const ep = await this.deps.endpoint();
    const res = await probeLocalBridge(ep);
    const msg = res.ok ? COPY.wizard.testOk(res.port, res.protocolVersion) : COPY.wizard.testFail(res.reason);
    this.statusEl?.setText(msg);
    new Notice(msg);
    return res;
  }

  onClose(): void {
    this.contentEl.empty();
    this.statusEl = null;
  }
}

export function registerSetupWizardCommand(plugin: Plugin, deps: WizardDeps): void {
  plugin.addCommand({
    id: SETUP_WIZARD_COMMAND_ID,
    name: COPY.commands.setupWizard(),
    callback: () => {
      new SetupWizardModal(plugin.app, deps).open();
    },
  });
}
