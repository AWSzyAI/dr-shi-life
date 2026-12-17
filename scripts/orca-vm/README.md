# Orca 直连 SSH 工作区

这条配方从 Windows 桌面启动，使用已有的 POSIX 主机。Orca 在远端主仓库旁为每个工作区创建独立的 Git 工作树。删除工作区时保留主机和主仓库，因此 `destroy: none` 会产生一条预期的警告。

## 一次性准备

桌面需安装 Node.js 和 OpenSSH。先通过可信渠道核验主机公钥，并确保 SSH 能免交互运行 `sh -s`。仅支持端口转发的密钥无法使用此配方。

在桌面用户目录的 `.config/orca/dr-shi-life-ssh.json` 填写连接信息。以下为示例。

```json
{
  "label": "Development host",
  "host": "dev.example.org",
  "port": 22,
  "username": "developer"
}
```

可选字段包括 `identityFile`（私钥路径）、`identitiesOnly`（布尔值），以及 `jumpHost` 和 `proxyCommand` 中的一项。代理命令会在桌面执行，只使用自己核验过的配置。不要填写密钥内容、口令或令牌。

远端需要 Git、Node.js（本地测试使用 22）、已登录的 Codex 和 Orca CLI。Git 推送使用远端已有的凭据。首次运行会将公开仓库克隆到 `~/dev/dr-shi-life`。已有主仓库会核对 origin 并获取 main，保留当前分支和本地改动。

## 验证

在桌面仓库运行 `orca vm recipe doctor direct-ssh --json`。准备好访问远端后，加上 `--provision` 验证连接和仓库。要在“运行于”菜单看到配方，主检出目录需要包含 `orca.yaml`。

在远端工作树运行 `orca vm env doctor --run-setup --json`，Linux 外部终端使用 Orca 自带的 `orca-ide`。设置命令 `node build.cjs` 在内存中构建并检查插件，不写入 main.js，也不部署到 Obsidian。另用 `node --test` 运行测试。
