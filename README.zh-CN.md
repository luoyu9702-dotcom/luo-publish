# 稿舟 · Gaozhou Publish

把一篇 Markdown 笔记整理成多个平台的草稿。在 Obsidian 里选择要分发的平台，稿舟准备标题、正文和配图，最后由你在浏览器中检查并发布。

[官网](https://gaozhou-809.pages.dev/) · [60 秒安装演示](https://gaozhou-809.pages.dev/install.mp4) · [安装指南](docs/install.md) · [隐私说明](docs/privacy-policy.md) · [English](README.md)

## 0.7.1 新功能

在发布中心勾选目标平台，保持「保存草稿」开启。升级时请同时更新 [Gaozhou Publish 桌面插件](https://community.obsidian.md/plugins/luo-publish)和[稿舟 Bridge 扩展](https://gaozhou-809.pages.dev/gaozhou-bridge-0.7.1.zip)，并在扩展管理页重新加载。

- **微信公众号** · 按标题生成 2.35:1 横版封面，从正文提取最多 120 字的摘要。可在侧栏修改，也可以在笔记属性中填写 `wechat_cover` 和 `wechat_summary`。稿舟会尝试上传封面、确认裁剪并保存到公众号草稿箱。发布前检查横版与方形预览。
- **X** · 尝试保存到平台草稿箱，可在「Drafts → Unsent posts」检查。
- **微博和 X** · 正文和配图一起备份到当前笔记库。关掉网页后，重新打开原笔记，在发布中心点「恢复到编辑器」。微博快捷发布页可能只支持本地副本。

| 状态 | 含义 |
| --- | --- |
| 已填入 | 网页编辑器已接收内容，关闭前请确认保存情况。 |
| 已保存 | 已收到平台的保存确认。 |
| 本地已保存 | 当前笔记库中已有图文副本。 |
| 待核对 | 请先查当前编辑页和草稿箱，避免重复填稿。 |

## 使用范围

仅支持桌面版 Obsidian。自动填入网页需要 Chrome 或 Edge 配套扩展。也可单独复制草稿和公众号排版 HTML。

- 免费版支持 X、小红书、B站专栏、CSDN、知乎、掘金，含基础 3:4 卡片、草稿预览和公众号 HTML 导出。
- Pro 增加微信公众号、微博、今日头条、即刻填稿和更多主题。公测期间可在订阅中心主动开启 7 天本地试用，不需要绑定支付工具。暂未开放真实付费，试用结束不扣款。
- 自动发布默认关闭。请使用自己的平台账号并遵守平台规则。上传及排版效果以各平台实际编辑器为准。

## 开始使用

下载[完整包](https://gaozhou-809.pages.dev/gaozhou-0.7.1.zip)，按照[步骤](docs/install.md)安装并完成配对。打开[示例笔记](brand/example.md)，点击侧栏帆船图标，先选一个平台尝试。不要公开配对令牌或授权密钥。

本地草稿桥只监听 127.0.0.1。公测版不默认连接授权服务。自行配置授权服务后，激活与刷新会发送密钥和设备哈希，规则同步使用签名票据。插件不会向授权服务发送笔记或图片。

[反馈问题](https://github.com/luoyu9702-dotcom/luo-publish/issues) · [MIT 许可证](LICENSE)
