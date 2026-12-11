# Dr.Shi Life

为一个特定 Obsidian 库写的个人仪表盘插件：待办卡片、思维导图看板、时间轴、重要×紧急四象限、日记入口、图片整理。

## 安装

推荐通过 [BRAT](https://github.com/TfTHacker/obsidian42-brat) 直接添加公开仓库 `AWSzyAI/dr-shi-life` 进行安装与自动更新（无需 GitHub token）；也可以手动将 Release 中的 `main.js`、`manifest.json`、`styles.css` 放进库的 `.obsidian/plugins/dr-shi-life/`，在设置里启用。

## 个人配置

个人信息不进仓库。在插件目录新建 `private.json`（已在 `.gitignore`）：

```json
{
  "displayName": "你的名字",
  "bluxBoardUrl": "https://…/apps/deck/board/<id>",
  "legacyPhdPath": "旧版单文件读博日记的路径.md"
}
```

不填也能用：首页问候不带名字，「Blux 云看板」按钮会提示先填地址。

## 开发

源码是 `ui.js` 和几个数据模块（`data.js`、`todos.js`、`journal.js`、`collection.js`、`images.js`、`image-mover.js`），`main.js` 由构建脚本拼出来：

```sh
node --test *.test.cjs                  # 测试
node build.cjs --apply                  # 生成 main.js
node build.cjs --deploy <插件目录路径>  # 构建并部署 main.js / styles.css / manifest.json（也可设环境变量 DRSHI_PLUGIN_DIR）
```

跨端开发（如 Windows）建议将本仓库克隆到 iCloud 目录之外（如 `C:\Users\szy\dev\dr-shi-life`），改完后通过 `--deploy` 将产物同步到库的 `.obsidian/plugins/dr-shi-life/`，避免 iCloud 破坏 `.git/`。

插件运行时的数据（`data.json`）和 iCloud 冲突副本都不进仓库。
