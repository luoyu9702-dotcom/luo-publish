# 稿舟 / Gaozhou privacy notice

This notice covers the desktop plugin and the 稿舟 Bridge extension, version 0.7.2.

The free workflow needs no account with the developer. There is no analytics SDK. The plugin reads your selected notes and attachments and stores drafts, queue data and status files in the current vault. Pairing data is stored in Obsidian SecretStorage where available, otherwise in local plugin data. Keep your vault configuration and pairing token private.

The extension uses local browser storage for pairing details and recent fill results. Tabs, scripting, alarms and host permissions allow it to contact the authenticated loopback bridge and fill creator pages for the platforms you select. It uses your existing browser login. Your content becomes subject to each platform's policies when filled, even if you do not click Publish. Auto-publishing is off by default.

With Save drafts enabled, X and Weibo copies include the text and images in the vault outbox. Vault sync and backups may copy these files. WeChat covers may be uploaded to the account’s media library. Check the editor or platform draft list before closing a tab.

The local trial stores its start time in plugin settings. If you explicitly configure a compatible licensing endpoint, it receives the license key and device hash for activation or refresh, and a signed ticket for rules. The plugin stores the license key, device identifier and signed ticket locally. No live purchases or customer mail service are included in the public build. Visiting external links contacts GitHub, Cloudflare Pages or the chosen publishing service.

To stop access, unpair or remove the extension and disable the plugin. Before deleting any local drafts or settings, back up the vault. Report privacy questions via GitHub without posting tokens or personal data.

## 中文说明

免费分发无需开发者账号，不含客户端统计。稿舟在当前库处理笔记和附件，保存草稿、状态、队列和配置。配对数据由 Obsidian 密钥存储或本地插件数据保存。扩展在浏览器本地保存配对信息与填入结果。发起分发后，内容会进入你选择的平台，可能被平台自动保存。自动发布默认关闭。开启保存草稿时，微博和 X 的图文副本写入当前笔记库的分发目录，可能随库同步或备份。公众号封面可能保存到该账号的图片库。

本地试用只记录开始时间。手动配置授权服务后，激活与刷新发送授权密钥和设备哈希，规则同步使用签名票据。授权信息保存在本地。公测版不含真实支付及邮件投递服务。可移除扩展、禁用插件并在备份后自行清理本地数据。
