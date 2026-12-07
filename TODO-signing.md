# 待办:签名与公证

- [ ] 正式发布前由团队统一生成 Developer ID Application 证书（`.p12`）并在 GitHub Secrets 配置以下变量：
  - `MACOS_CSC_LINK`：`.p12` 证书的 base64 编码
  - `MACOS_CSC_KEY_PASSWORD`：`.p12` 证书导出密码
  - `APPLE_ID`：用于公证的 Apple ID 邮箱
  - `APPLE_APP_SPECIFIC_PASSWORD`：Apple ID 应用专用密码
  - `APPLE_TEAM_ID`：Apple Developer Team ID
- 对应 CI 流水线（`.github/workflows/release.yml`）与 `electron-builder.config.cjs`（`hardenedRuntime: true`）已就绪，注入上述 Secrets 后打 `v*` tag 即自动执行签名与公证。
