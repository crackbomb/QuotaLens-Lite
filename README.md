# QuotaLens Lite

用 Codex 写了这么久的代码，折成 API 单价大概值多少？打开 QuotaLens Lite，就能看到本机用量、金额估算和可分享的战报。

**[下载最新版本](https://github.com/crackbomb/QuotaLens-Lite/releases/latest)**　·　[让 AI 帮我装](AGENTS.md)　·　[查看计价代码](ui/ledger.js)　·　[查看读取范围](core/main.go)

![示例用量界面，全部为合成数据](assets/preview.png)

## 直接交给你的 AI

把下面这句话发给能操作这台电脑的 AI 即可。

> 请从 https://github.com/crackbomb/QuotaLens-Lite 的最新正式 Release 帮我安装或更新 QuotaLens Lite。按这台电脑的系统选安装包，核对同次发布的 SHA256SUMS.txt，按仓库 AGENTS.md 安装并验证能启动。无需登录、读取我的账号或上传任何日志。

## 自己安装

| 系统 | 下载和安装 |
| --- | --- |
| Windows 10 / 11 x64 | 在发布页下载以 `Windows-x64.exe` 结尾的安装包。双击后为当前用户安装，从开始菜单打开。也可以完整解压 `Windows-x64-portable.zip`，运行 `QuotaLensLite.exe`。需要 .NET Framework 4.8 与 [Microsoft Edge WebView2 运行时](https://developer.microsoft.com/zh-cn/microsoft-edge/webview2/)。 |
| macOS 13 及以上 | Apple 芯片和 Intel 使用同一个 `macOS-universal.dmg`。打开镜像，将 QuotaLens Lite 拖进「应用程序」。 |

应用没有商业代码签名。Mac 版使用临时签名，未经 Apple 公证。系统可能提示未识别的开发者，建议先核对下载来源与校验值。遇到安全提示请参考 [Apple 说明](https://support.apple.com/zh-cn/102445)，保留系统保护。

点窗口底部「检查更新」会在浏览器打开本项目的 GitHub 发布页。退出旧版后运行新安装包，或替换便携文件夹、Mac 应用。日常统计无需联网，无常驻服务。

## 看用量，发战报

- **看历史**　默认显示所有可读记录，支持今天、近 7 天、近 30 天、本月、今年和自选日期。点「刷新」重新读取。展开模型行查看明细。
- **分享图片**　点「分享战报」预览，可隐藏金额，复制图片或保存 PNG。只分享预览中的内容。下面的截图使用合成数据。
- **两台电脑**　在另一台电脑点右上角「本机 → 导出汇总」，自行传到这台电脑，再点「本机 → 导入汇总」。可切换本机、另一台和两台合计。每次导入只替换第二份汇总，退出即清空。导出始终只含本机数据。
- **记录边界**　离线工具无法辨别是否属于同一账号。相同汇总会被拦截，两份不同的文件若含部分相同会话，请分开看。这里没有账号绑定、自动配对或后台上传。

![战报预览，全部为合成数据](assets/sharing.png)

## 隐私与口径

- 只读 `CODEX_HOME` 指定的 Codex 数据目录，默认 `~/.codex`。查找 `sessions`、`archived_sessions` 下的 `rollout-*.jsonl` 和 `rollout-*.jsonl.zst`。首次打开和手动刷新各扫描一次，日志很多时需要稍等。
- 跳过对话、指令和工具内容。扫描器在内存中用会话与响应标识去重，只向界面输出按本地日期、公开模型名、速度和长短上下文聚合的计数与读取状态。不读取认证文件、API 密钥或诊断数据库，不请求服务商接口，不收集遥测。
- 汇总文件会包含每日活动、模型、速度和用量，请只交给信任的人。战报图片中会显示统计期间、用量、活跃天数等预览信息；导出前可隐藏金额。
- 本机多个账号的记录会一起统计。已删除、未落盘、其他设备或仅在云端发生的活动可能不在内。没有记录时会提示，没有已知价格时保留 Token 并显示未计价。
- **金额是按文本 API 公开单价估算的美元等值**，与订阅账单、套餐周限额、可领的 API 赠额相互独立。软件不显示真实剩余额度，也不把套餐月费乘以固定倍数。

## 怎么计算

内置价格表日期为 2026-12-29，所有历史记录按这张表重新估算。输入已含缓存命中，命中先从普通输入中扣除再按缓存价计算。推理已含在输出中。已知缓存写入按 30 分钟保留档估算。

- 支持长上下文分档的模型，单次输入含缓存严格超过 272,000 时，整次输入和命中按两倍，输出按 1.5 倍计。汇总中的累计差值缺少逐请求证据，不据此触发长档。
- 快速模式按可识别的模型对应单价计算，加价已包含在金额中。速度未知、缺少快速报价或快速不适用该档位时使用标准价。持续模式统计和快速模式可以重叠，持续本身不额外计费。
- 优先使用逐响应记录。旧日志可能只有累计计数，会显示近似标记。工具、图片、语音、折扣、实际缓存保留时长等因素未纳入。不同设备按各自的本地日期记账。
- 可在应用内查看单价。核对来源包括 [OpenAI 文本定价](https://developers.openai.com/api/docs/pricing)、[Fast 定价](https://openai.com/api-fast-mode/)、[模型目录](https://developers.openai.com/api/docs/models)、[Codex 用量说明](https://learn.chatgpt.com/docs/pricing) 和 [API 赠额说明](https://developers.openai.com/api/docs/guides/chatgpt-api-credits)。

## 自行构建

需要 Node.js 20+ 和 Go 1.25+。前端无 npm 依赖。完整的两个平台构建过程见 [GitHub Actions 工作流](.github/workflows/build.yml)。

```sh
node --test tests/ledger.test.cjs
node build-ui.cjs
cd core
go mod verify
go test ./...
cd ..
```

Windows 的 PowerShell 7，使用 .NET Framework 编译器和指定版本的 WebView2 SDK。

```powershell
$env:CGO_ENABLED = '0'
Set-Location core
go build -trimpath -buildvcs=false -ldflags='-s -w' -o ../out/meter.exe .
Set-Location ..
pwsh -File windows/build.ps1 -Test
```

Mac 需要 Xcode 命令行工具。

```sh
cd core
for arch in arm64 amd64; do
  CGO_ENABLED=0 GOARCH="$arch" go build -trimpath -buildvcs=false -ldflags='-s -w' -o "../out/meter-darwin-$arch" .
done
cd ..
bash mac/build.sh
bash mac/test.sh
```

产物位于 `out/`。示例和测试只使用合成数据。反馈问题时请勿上传个人会话、账户文件或完整汇总。

独立社区工具，与 OpenAI 无隶属关系。项目采用 [MIT 许可证](LICENSE)，相关依赖见 [第三方声明](THIRD_PARTY_NOTICES.md)。
