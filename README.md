# 稿舟 · Gaozhou Publish

**0.7.3 预审资料** · 本分支只用于 Obsidian 社区目录的预审，尚未发布新版。安装请使用[现有正式版本](https://community.obsidian.md/plugins/luo-publish)。

This branch contains the manifest and review documentation for an unpublished desktop plugin build. The new client source is closed and is supplied separately to the Obsidian Community directory for review. No release files are distributed here.

## Use and permissions

Gaozhou Publish prepares platform-specific drafts from Markdown notes in Obsidian Desktop. Choose the destinations in the side panel and check the text and attachments in each editor before publishing. Browser filling requires a separately installed companion extension and sign-in to the destination sites. Automatic publishing is off by default.

The plugin reads notes and attachments, writes drafts and status files in the vault, and stores local settings and a pairing secret. The extension connects to a loopback service on 127.0.0.1. When you choose to fill a draft, the selected sites receive its contents and images. Some sites save drafts or images automatically. The plugin does not send notes to a licensing service.

Six destinations are free. Pro adds four destinations and extra themes. The beta offers an optional seven-day trial without checkout or automatic renewal. There is no default subscription server. Configuring activation or refresh sends the license key and device hash to the chosen endpoint. See the [privacy notice](https://github.com/luoyu9702-dotcom/luo-publish/blob/0.7.2/docs/privacy-policy.md).

## License scope

The [MIT notice](LICENSE) applies to the previously released MIT material and public metadata carried over here. Prior grants remain unchanged. This metadata branch grants no rights to unpublished implementation code or hosted services.
