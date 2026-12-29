# 帮用户安装或更新 QuotaLens Lite

只在用户明确要求安装或更新时执行。只问用法或版本时，直接回答。全程无需登录 GitHub、读取账户信息或查看真实会话日志。

1. 确认系统和已装版本。只从 [QuotaLens Lite 官方仓库](https://github.com/crackbomb/QuotaLens-Lite) 的 [最新正式版](https://github.com/crackbomb/QuotaLens-Lite/releases/latest) 下载。可直接用浏览器或[公开 API](https://api.github.com/repos/crackbomb/QuotaLens-Lite/releases/latest)，读取 `tag_name` 和 `assets[].browser_download_url`。无需克隆或编译。已是最新版就告知用户，不降级。
2. 从同一次发布下载 `SHA256SUMS.txt` 和下表对应的文件。`<版本>` 为去掉开头 `v` 的版本号。Windows 用 `Get-FileHash -Algorithm SHA256 -LiteralPath '文件路径'`，Mac 用 `shasum -a 256 '文件路径'`。核对清单中的完整文件名和哈希值，缺项或不一致就停止。
3. 更新前先退出旧版，沿用原安装方式和位置。只替换 QuotaLens Lite 自己的文件，保留另存的图片、汇总和其他应用。

| 系统 | 发布文件 | 安装方法 |
| --- | --- | --- |
| Windows 10/11 x64 | `QuotaLens-Lite-<版本>-Windows-x64.exe` | 当前用户安装，无需管理员权限。自动验收可用 `--no-launch`，从开始菜单打开。 |
| Windows x64 便携版 | `QuotaLens-Lite-<版本>-Windows-x64-portable.zip` | 完整解压到独立文件夹，打开 `QuotaLensLite.exe`。 |
| macOS 13 及以上，Apple 芯片或 Intel | `QuotaLens-Lite-<版本>-macOS-universal.dmg` | 挂载后将 `QuotaLens Lite.app` 复制到 `~/Applications`，再推出磁盘映像。 |

macOS 版未经 Apple 公证。首次打开前请参考 [Apple 安全说明](https://support.apple.com/zh-cn/102445)。遇到 Gatekeeper 或 SmartScreen 拦截时，告知用户具体提示，不代为绕过，不关闭系统保护。

安装后核对 Windows 应用文件版本或 Mac 的 `CFBundleShortVersionString`。自动试启动时，仅给测试进程设置指向临时空目录的 `CODEX_HOME`，确认窗口能打开即可。只报告版本、安装位置和启动结果，不输出用量或金额。未安装或未启动成功时如实说明。
