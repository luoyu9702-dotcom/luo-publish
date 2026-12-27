# Gaozhou Publish · 稿舟

Turn a Markdown note into platform-specific drafts in Obsidian Desktop. Generate 3:4 Xiaohongshu cards, prepare styled WeChat articles, and fill browser editors for review.

[中文说明](README.zh-CN.md) · [Install and watch the demo](https://gaozhou-809.pages.dev/#install) · [Privacy](docs/privacy-policy.md) · [Release files](https://github.com/luoyu9702-dotcom/luo-publish/releases/tag/0.7.2)

![Gaozhou desktop setup and example cards](brand/guide.jpg)

## Quick start

1. Install **Gaozhou Publish** from the [Obsidian community directory](https://community.obsidian.md/plugins/luo-publish). For manual installation, extract the [complete package](https://gaozhou-809.pages.dev/gaozhou-0.7.2.zip). Copy the entire `luo-publish` folder into the plugins folder of your vault's configuration directory, usually `.obsidian/plugins/`. Enable Gaozhou Publish under **Settings → Community plugins**. Existing users keep their plugin ID and folder.
2. Install the companion **稿舟 Bridge** extension. In Chrome or Edge, open the extensions page, enable Developer mode and choose **Load unpacked**. Select the extracted `bridge` folder and keep it in place. If you installed the Obsidian plugin separately, get the [extension only](https://gaozhou-809.pages.dev/gaozhou-bridge-0.7.2.zip).
3. Click the plugin address in the Obsidian status bar to copy the pairing token. Paste it into the extension and pair with the current vault. Sign in to your target sites in the same browser profile.
4. Open a note, click the sailboat icon, select one platform and fill the draft. Check all text and images before publishing. Try [this example](brand/example.md).

The extension is required for browser filling. You can still copy a draft or export styled WeChat HTML without the extension. The plugin also includes an optional local archive workflow.

## New in 0.7.2

**Automatic WeChat covers** use Chinese word boundaries and measured text widths to balance up to three lines. The layout keeps punctuation with its phrase where possible, and avoids splitting English words, version numbers, percentages and emoji. Leave the cover path empty to generate a cover, or set `wechat_cover` to use your own image. Review both crops before posting.

![An automatic WeChat cover with a two-line Chinese title](brand/cover-072.jpg)

## Saving and recovering drafts

Update **both** the [desktop plugin](https://community.obsidian.md/plugins/luo-publish) and [Gaozhou Bridge](https://gaozhou-809.pages.dev/gaozhou-bridge-0.7.2.zip). Replace the extension files in the folder Chrome or Edge already loads, then click **Reload** on the extensions page.

In Publish Center, select a platform and leave **Save drafts** enabled to use these options.

- **WeChat Official Accounts** · Gaozhou generates a landscape cover from the title, suggests a summary of up to 120 characters and tries to save the article. Edit either field in the sidebar or set `wechat_cover` and `wechat_summary` in your note. Review both cover crops. A single local PNG, JPEG or WebP on its own line at the end of the note can be included as the last illustration.
- **X** · Gaozhou tries to save the post to Drafts. Check **Drafts → Unsent posts** before posting.
- **Weibo and X** · Gaozhou keeps a copy of the text and images in the vault. Use **Restore to editor** to recover it. Weibo's quick composer may only offer a local copy.

**已填入** means the content reached the editor. **已保存** means Gaozhou received a save confirmation from the platform. **本地已保存** marks a vault copy. If you see **待核对**, check the existing editor and draft list before retrying to avoid duplicates.

## Platforms and Optional Payments

- Free without a developer account or license key — X, Xiaohongshu, Bilibili, CSDN, Zhihu and Juejin. Includes basic cards, HTML export and draft preview.
- Optional Pro features — WeChat Official Accounts, Weibo, Toutiao and Jike filling plus additional themes. These features are intended for paid licensing. The public beta includes a one-time opt-in seven-day local trial. There is no live checkout or automatic renewal in this release. After the trial, local notes and drafts remain available.
- You need accounts on the platforms you use. Web editors can change and may require manual upload, login or confirmation. This project is independent of Obsidian and the supported publishing platforms.

## Permissions and data

- **Desktop Only.** Uses Node.js and Electron for loopback HTTP, file IO, cryptography, clipboard and opening the browser. No mobile support.
- **Network use.** An authenticated local bridge listens on `127.0.0.1`, usually port 27125 with fallback ports. The extension contacts that bridge and the sites you select. On distribution, the selected content and attachments enter those platforms' editors, where drafts may be saved. WeChat cover images may also enter the account’s media library. No notes are sent to a developer server.
- **Optional services.** No default subscription endpoint is configured. Self-hosted activation and refresh send a license key and device hash to the endpoint you set. Rule synchronization uses a signed token. The public client contains no payment service or credentials. A self-hosted deployment needs a matching verification key at build time. The product website on Cloudflare Pages and GitHub are opened only on request.
- **File access.** The plugin reads notes and local attachments and writes drafts and status files inside your vault. If you sync this vault, local draft copies may also sync. It stores a temporary `push-queue.json` in the plugin data folder, local settings and a pairing secret. It does not require access to files outside the vault. The browser loads its extension from the directory you choose.
- **Auto-publish** is disabled by default. For supported platforms it requires explicit setup and a confirmation step. Publishing can be irreversible.
- No client telemetry. See the [privacy notice](docs/privacy-policy.md) for storage details. Never share pairing tokens or licensing credentials in issues.

## Build the clients

Use Node.js 22 and pnpm 10. From the repository root run:

```sh
pnpm install --frozen-lockfile
pnpm build:plugin
pnpm build:ext
```

The desktop bundle is `packages/plugin/main.js`. Use it with the root `manifest.json` and `packages/plugin/styles.css`. The browser extension is built under `packages/bridge-ext/dist/`. The client ID stays `luo-publish` for compatibility.

## License

[MIT](LICENSE). Report problems on [GitHub Issues](https://github.com/luoyu9702-dotcom/luo-publish/issues).
