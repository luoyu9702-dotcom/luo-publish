# 稿舟 · Gaozhou Publish

把一篇 Markdown 笔记整理成多个平台的草稿。在 Obsidian 里选择要分发的平台，稿舟准备标题、正文和配图，最后由你在浏览器中检查并发布。

[官网](https://gaozhou-809.pages.dev/) · [60 秒安装演示](https://gaozhou-809.pages.dev/install.mp4) · [安装指南](docs/install.md) · [隐私说明](docs/privacy-policy.md) · [English](README.md)

## 0.7.0 更新

勾选目标平台后，可在发布中心核对排版、字数和配图顺序。公众号适配新版标题框，小红书卡片改进分页、列表和代码行号，微博与 X 改进链接和话题处理。请同时更新浏览器扩展。[查看完整更新和升级方法](CHANGELOG.md)

## 使用范围

仅支持桌面版 Obsidian。自动填入网页需要 Chrome 或 Edge 配套扩展。也可单独复制草稿和公众号排版 HTML。

- 免费版支持 X、小红书、B站专栏、CSDN、知乎、掘金，含基础 3:4 卡片、草稿预览和公众号 HTML 导出。
- Pro 增加微信公众号、微博、今日头条、即刻填稿和更多主题。公测期间可在订阅中心主动开启 7 天本地试用，不需要绑定支付工具。暂未开放真实付费，试用结束不扣款。
- 自动发布默认关闭。请使用自己的平台账号并遵守平台规则。上传及排版效果以各平台实际编辑器为准。

## 开始使用

下载[完整包](https://gaozhou-809.pages.dev/gaozhou-0.7.0.zip)，按照[步骤](docs/install.md)安装并完成配对。打开[示例笔记](brand/example.md)，点击侧栏帆船图标，先选一个平台尝试。不要公开配对令牌或授权密钥。

本地草稿桥只监听 127.0.0.1。公测版不默认连接授权服务。自行配置授权服务后，激活与刷新会发送密钥和设备哈希，规则同步使用签名票据。插件不会向授权服务发送笔记或图片。

[反馈问题](https://github.com/luoyu9702-dotcom/luo-publish/issues) · [MIT 许可证](LICENSE)
