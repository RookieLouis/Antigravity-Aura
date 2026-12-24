---
name: aura-diagnostics
description: 诊断 Antigravity 下 UE 5.9 原生 unreal_mcp / insights_mcp 与 Aura 本地 ue_ins / ue_ed MCP 的插件加载、Stdio Schema 透传代理、64 字符命名限制、零额度屏蔽、本地端口与 UE 编辑器连接问题，并在用户授权范围内修复配置。适用于 Antigravity-Aura / UE MCP 故障排查，不用于执行 UE 资产修改。
---

# Antigravity-Aura MCP 诊断指南

先逐层定位故障发生在哪一层，再在用户已授权范围内做最小精准修复；自检过程全程保持只读、不启动或接管编辑器、不消耗 Aura 额度。

## 分层排查顺序（由外到内）

### 1. 插件发现与配置层（Antigravity Language Server）
- 核对插件目录 `~/.gemini/config/plugins/antigravity-aura/` 下的 `plugin.json`、`mcp_config.json`、`rules/AGENTS.md` 与 `scripts/mcp-schema-proxy.mjs` 是否存在且 JSON 语法有效（PowerShell 读取含中文 JSON 时务必加 `-Encoding UTF8`）。
- 通过 Language Server 的 `GetAllPlugins`（字段投影过滤，禁止原样打印未过滤响应）确认 `antigravity-aura` 处于 `disabled: false`，且已注册 4 个 MCP：`antigravity-aura_unreal_mcp`、`antigravity-aura_insights_mcp`、`antigravity-aura_ue_ins`、`antigravity-aura_ue_ed`。
- 若用户希望开关或卸载插件，引导到 `[Antigravity-Aura](customization://antigravity-aura)` 页面操作；**绝不手工编辑或读取 `~/.gemini/config/config.json`**。

### 2. Schema 同步与 64 字符命名预算层
- 精准检查 `~/.gemini/antigravity/mcp/` 下 **4 个活跃目录**（`antigravity-aura_unreal_mcp`、`antigravity-aura_insights_mcp`、`antigravity-aura_ue_ins`、`antigravity-aura_ue_ed`）的同步 `.json` 数量与内容：
  - **基线参考值（以 Aura 1.4.4 为例，实际以当前 `mcp_config.json` 与上游 `tools/list` 差集为准）**：`unreal_mcp` = **4**、`insights_mcp` = **4**、`ue_ins` = **53**、`ue_ed` = **107**（含已放行的云端 Autopilot `verification_agent`），且 **0 个工具出现 `"parameters": null`**。
  - **排查历史残留缓存**：若 `~/.gemini/antigravity/mcp/` 下存在历史改名遗留目录（如 `antigravity-aura_unreal_editor`、`antigravity-aura_unreal_inspector`），切勿与活跃目录混查；先备份后清理，避免误报 `parameters: null`。
- 若活跃目录中某个工具出现 `"parameters": null` 或调用报 `tool ... is not enabled`：
  1. 核对前缀总长 `len("mcp_<plugin>_<server>_<tool>") <= 64`（`antigravity-aura_ue_ins` 留给工具名最多 36 字符，`antigravity-aura_ue_ed` 最多 37 字符）；
  2. 运行 `node --check <plugin>/scripts/mcp-schema-proxy.mjs` 确认代理脚本无语法错误，并核对 `mcp_config.json` 是否正确通过 `node .../scripts/mcp-schema-proxy.mjs --max-name-len <36|37> -- ...` 启动、`command` 指向有效的 `node.exe`（桌面端未继承 PATH 时使用绝对路径）；
  3. 核对代理脚本未向 `stdout` 输出任何非 JSON-RPC 杂讯（日志只能走 `stderr`）。

### 3. 零 Aura 额度防线与死代理检查层
- 确认 `mcp_config.json` **未接入** `aura`（`aura-mcp.mjs` / `aura_specialist*`）及任何带 bearer token 的 Aura 内部 harness HTTP 端点。
- 核对 `AURA_MCP_HIDDEN_TOOLS` 已屏蔽（以下数量以 Aura 1.4.4 为基线，升级后以实测 `tools/list` 为准）：
  - `ue_ins`（13 个）：`review_blueprint`、云端生图/动作/3D 生成与内部工具；
  - `ue_ed`（56 个）：19 个云端开发/生成/冗余工具（仅放行 `verification_agent` 作为云端 Autopilot 按需验收工具）+ 37 个脱离 Aura 宿主会返回 `epic_tools_disabled` / `perf_unavailable` 的 `"route": "epic"` 代理存根。
- 如 Aura 客户端升级后新增了新的云端 `*_agent` 或 `epic_tools_disabled` 存根，先用本地 stdio `tools/list` 探测核实，再同步补入 `AURA_MCP_HIDDEN_TOOLS`。

### 4. 本地端口与 UE 编辑器连接层
- **UE 5.9 原生 `unreal_mcp`（`http://127.0.0.1:8000/mcp`）**：
  - 调用只读 `list_toolsets` 验证；若 `ECONNREFUSED 127.0.0.1:8000`，核对 UE 5.9 编辑器是否已打开，以及 `ModelContextProtocol` 和 `AllToolsets` 插件是否已启用。
- **UE 5.9 原生 `insights_mcp`（`UnrealInsightsMCP.exe -mcp-proxy`）**：
  - 先确认 `mcp_config.json` 中的 `UnrealInsightsMCP.exe` 绝对路径与当前 UE 引擎安装目录一致；再调用只读 `list_toolsets` 确认返回 11 个工具集（含 `trace-live`），随后调用 `call_tool(toolset_name="trace-live", tool_name="trace_targets")` 核对是否经 MessageBus 发现当前 UE 编辑器进程；若 `trace-live` 缺失，核对 `args` 是否包含 `"-mcp-proxy"`。
- **Aura 本地桥接（`ue_ins` / `ue_ed` → 默认端口 `41250` / RemoteControl `30010`）**：
  - 优先调用静默只读的 `antigravity-aura_ue_ins.get_editor_status`，核对 `state: connected`、`project` 路径、`pid` 与 `engine_version`。**不要用 `get_unreal_context` 当连接探针**（其可能导出预览截图）。
  - 若 `ue_ed` 写操作被拒，调用 `antigravity-aura_ue_ed.is_pie_active` 检查是否忘记退出 PIE，或是否同时打开了多个 UE 编辑器实例。
  - 若 stdio 启动报错找不到 Node、Python 或脚本路径，核对 `node.exe` 绝对路径以及 Aura 升级后 `%LOCALAPPDATA%\Aura\python\runtime\` 与 `%LOCALAPPDATA%\Aura\plugin-python\` 的实际版本目录名是否变化，更新 `mcp_config.json` 即可。

### 5. 安全边界与配置修复约定
- **严禁读取或复制凭据文件**：绝不查看 `session.json`、`refresh_token.txt`、`session_token.txt`、`.env`、`auth.json` 或 `~/.gemini/config/config.json`。
- **不绕过宿主鉴权与计费安全边界**：云端 Autopilot 仅通过官方 `ue_ed.verification_agent` 经 Aura 桥接调用；严禁读取 `session.json`/`*_token.txt`、强连内部 `brain.json` 或探测未公开计费接口查询余额。官方 MCP 未暴露公开额度查询工具，当 `verification_agent` 报额度/限额不足或不可用时，自动降级为当前 Antigravity 主模型驱动 `ue_ed` 本地 PIE 工具链（0 额度）。
- **修复前先备份**：修改 `mcp_config.json`、插件脚本或配置前，备份受影响原文件到 `D:\02 GameDev\03_Backup\Aura\<月份>月\<task>\<timestamp>\`（时区 `Asia/Shanghai`，月份不补零），修复后重跑只读探测复验。

## 交付格式
默认中文交付，简明列出：
1. **定位到的故障层**（1–5 层）与实测证据；
2. **已完成的修复与复验结果**（含备份路径）；
3. 若受限于编辑器未开启或外部环境，明确给出剩余手动步骤。

## 实践改进上报与持续迭代闭环

在排查与修复实践中，若发现以下任一可改善项，**必须在回复末尾单列 `## Skill 与工具流程改进建议` 小节主动上报**（与同会话其他自定义 Skill 合并输出；无真实问题则省略，绝不硬凑）：

- **版本与清单漂移**：Aura 或 UE 升级导致默认路径、活跃工具数基线、`AURA_MCP_HIDDEN_TOOLS` 屏蔽清单或新增超长工具名（需更新 `mcp-schema-proxy.mjs` 别名）与本手册不符。
- **缓存与代理新坑点**：发现旧 MCP 缓存目录残留、新的 Schema 规范化边缘情况（如新的 JSON Schema 关键字导致 `parameters: null`）或端口/进程冲突新模式。
- **排查流程绕路**：某类高频故障可通过新增检查项、脚本自检命令或调整排查顺序显著缩短定位耗时。

**闭环要求**：每条注明「类型与涉及对象、实测现象与根因、可落地改法」；**未经用户同意不擅自修改插件或 Skill 文件**。经用户确认后，先备份至 `D:\02 GameDev\03_Backup\Aura\<月份>月\<task>\<timestamp>\`，再更新文档/配置、重跑只读探测验证并提示是否同步本机源码仓库，随后在下次排错实践中复验闭环。
