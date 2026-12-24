# Antigravity-Aura

[简体中文](#中文说明) · [English](#english)

## 中文说明

**Antigravity-Aura** 是一个面向 [Google Antigravity](https://antigravity.google/) 的全局/工作区插件包（`v0.3.3`），用于让当前 Antigravity 主模型（如 **Gemini 4 Neon**）通过本地 **UE 5.9 原生 `unreal_mcp` + `insights_mcp`**（GraphDSL 审查/编译/Diff、Asset/Object JSON、Python 自动化底座、FabToolset、Unreal Insights Trace 实时采集分析及全领域工具集）与经轻量 Stdio Schema 透传代理规范化的 **Aura 本地 `ue_ins` / `ue_ed` MCP** 直接完成 Unreal Engine 开发、编译与 PIE 验收（**除 Autopilot `verification_agent` 外零 Aura 额度消耗**），并自动识别协同已安装的 `ue5-architecture` 与 `ue5-epic-cpp-standard` 技能。本仓库仅包含插件规范、技能文档、透传代理脚本与示例配置，**不包含任何 Aura 源码或二进制文件**。

### 核心组成

- **常驻红线规则**：[rules/AGENTS.md](rules/AGENTS.md)（零 Aura 额度原则、PIE 验收自由择优、防并发冲突、先查后改与路径核实、修改前备份、自动协同 `ue5-architecture` / `ue5-epic-cpp-standard`、5 步实践改进上报与持续迭代闭环）
- **轻量 Stdio Schema 透传代理**：[scripts/mcp-schema-proxy.mjs](scripts/mcp-schema-proxy.mjs)（零外部依赖、不触碰 Aura 源码；透明规范化 `$defs`/`$ref`/`default: null` 并解决 Antigravity 64 字符工具名上限，全量解锁 `ue_ins` 53/53 与 `ue_ed` 107/107 工具：106 本地零额度 + 1 按需云端 `verification_agent`）
- **MCP 示例模板**：[mcp_config.example.json](mcp_config.example.json)（内置代理启动参数与已验证的 `AURA_MCP_HIDDEN_TOOLS`，一键屏蔽所有云端扣费代理/生成工具及离线不可用的 `"route": "epic"` 代理存根；本机 `mcp_config.json` 已被 `.gitignore` 忽略）
- **3 项技能（含 3 份按需加载参考手册）**：

| 技能 | 路径 | 用途 |
| --- | --- | --- |
| `unreal-workflow` | [skills/unreal-workflow/SKILL.md](skills/unreal-workflow/SKILL.md) | UE 5.9 原生 `unreal_mcp` 优先五大范式（GraphDSL 审查与 Diff / Asset-to-JSON / 扩展领域工具集含 `FabToolset` / Python 自动化底座 / Insights 与性能巡检模板 + 80+ 引擎内置官方 Skills）配合 Aura 本地 `ue_ins` / `ue_ed` 与 PIE 择优验收，自动协同 `ue5-architecture` 与 `ue5-epic-cpp-standard`。 |
| `aura-diagnostics` | [skills/aura-diagnostics/SKILL.md](skills/aura-diagnostics/SKILL.md) | Antigravity 架构 5 层诊断：插件加载、活跃目录 64 字符命名预算与历史残留缓存排查、零额度防线、`127.0.0.1:8000` / `41250` 端口与 UE 编辑器连接及安全边界排查。 |
| `aura-app-workflow` | [skills/aura-app-workflow/SKILL.md](skills/aura-app-workflow/SKILL.md) | Aura 桌面应用维护、备份、本机对话缓存查找、图文/视频报告与按月归档约定（内置交付前自检清单）。 |

`unreal-workflow` 按需参考手册（Progressive Disclosure，平时零上下文占用）：
- [UE 5.9 MCP 工具集速查手册](skills/unreal-workflow/references/ue5.9-mcp-toolsets.md)
- [Aura 本地 MCP 工具速查手册](skills/unreal-workflow/references/aura-mcp-tools.md)
- [Aura 本地 MCP 与 UE 5.9 MCP 协同最佳实践指南](skills/unreal-workflow/references/mcp-best-practices.md)

### 安装与配置

1. 克隆到 Antigravity 全局插件目录（对所有工作区生效）：

```powershell
git clone https://github.com/RookieLouis/Antigravity-Aura.git "$HOME\.gemini\config\plugins\antigravity-aura"
```

   或仅安装到单个工作区 `.agents\plugins\antigravity-aura`。

2. 复制 [mcp_config.example.json](mcp_config.example.json) 为同目录下的 `mcp_config.json`，将其中的 `D:\Path\To\UE_5.9\...`（`UnrealInsightsMCP.exe`，默认以 `-mcp-proxy` 守护进程模式启用 `trace-live`）、`<YOUR_USER>`、`<PYTHON_RUNTIME_DIR>` 与 `<AURA_PLUGIN_PYTHON_VERSION>` 替换为你本机的 UE 5.9 与 Aura 实际路径（若桌面端未继承 `node` 路径，可将 `"command": "node"` 替换为 `node.exe` 绝对路径）。

3. （可选推荐）一并安装 [ue5-skills](https://github.com/RookieLouis/ue5-skills)（提供 `ue5-architecture` 与 `ue5-epic-cpp-standard`），本插件会自动按职责边界协同调用。

4. 在 Antigravity **Customizations / Plugins** 页面可一键开关整套插件（含 MCP、规则与技能），新配置从下一轮对话自动生效。

---

## English

**Antigravity-Aura** (`v0.3.3`) is a plugin for [Google Antigravity](https://antigravity.google/) enabling **zero-Aura-credit** Unreal Engine development (excluding optional Autopilot `verification_agent` playtests) driven directly by Antigravity models (e.g., Gemini 4 Neon) over local **UE 5.9 native `unreal_mcp` + `insights_mcp`** (GraphDSL authoring/review/diff, Asset/Object JSON, Python automation foundation, `FabToolset`, Unreal Insights live trace capture/analysis, and domain toolsets) and **Aura local `ue_ins` / `ue_ed` MCP** servers wrapped by a zero-dependency stdio schema/name-length normalizer. It also automatically coordinates with installed `ue5-architecture` and `ue5-epic-cpp-standard` skills. This repository contains only skills, rules, sanitized configuration templates, and lightweight helper scripts — **no Aura source code or binaries are included**.

### What's Included

- **Always-on guardrails**: [rules/AGENTS.md](rules/AGENTS.md) (zero-Aura-credit boundary, flexible local/cloud PIE verification, no concurrent edits during Autopilot/PIE recording, inspect-before-edit, mandatory pre-edit backups, automatic `ue5-architecture` / `ue5-epic-cpp-standard` collaboration, and 5-step closed-loop continuous iteration).
- **Lightweight Stdio Schema & Name-Length Proxy**: [scripts/mcp-schema-proxy.mjs](scripts/mcp-schema-proxy.mjs) (zero dependencies, never touches Aura source code; inlines `$defs`/`$ref`, strips invalid `default: null`, and deterministically aliases over-length tool names to stay within Antigravity's 64-char prefixed tool name limit, unlocking 53/53 `ue_ins` and 107/107 `ue_ed` tools — 106 local zero-credit + 1 optional cloud `verification_agent`).
- **Sanitized MCP config template**: [mcp_config.example.json](mcp_config.example.json) with verified `AURA_MCP_HIDDEN_TOOLS` filters (`mcp_config.json` stays gitignored for machine-local paths).
- **Skills & on-demand references**:
  - **`unreal-workflow`** ([SKILL.md](skills/unreal-workflow/SKILL.md)) + progressive-disclosure references: [UE 5.9 MCP Toolsets](skills/unreal-workflow/references/ue5.9-mcp-toolsets.md), [Aura Local MCP Tools](skills/unreal-workflow/references/aura-mcp-tools.md), and [Cross-MCP Best Practices & Playbooks](skills/unreal-workflow/references/mcp-best-practices.md).
  - **`aura-diagnostics`** ([SKILL.md](skills/aura-diagnostics/SKILL.md)): 5-layer Antigravity-Aura MCP diagnostics.
  - **`aura-app-workflow`** ([SKILL.md](skills/aura-app-workflow/SKILL.md)): Aura desktop app maintenance, backup, reporting, and pre-delivery checklist.

### Installation

```bash
git clone https://github.com/RookieLouis/Antigravity-Aura.git ~/.gemini/config/plugins/antigravity-aura
```

Copy `mcp_config.example.json` to `mcp_config.json` in the installed plugin directory and fill in your local Node, Aura Python runtime, and `MCP/` script paths.

## License

MIT License — see [LICENSE](LICENSE).
