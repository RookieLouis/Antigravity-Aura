---
name: unreal-workflow
description: 在 Antigravity 中优先使用 UE 5.9 原生 unreal_mcp（Graph DSL 整图编译与审查/Diff、Asset/Object 结构化 JSON、Python 自动化底座、FabToolset、Insights/性能巡检及 MetaSounds/Niagara/PCG/Networking/StateTree/UMG-MVVM 等扩展工具集）配合 Aura 本地 ue_ins / ue_ed（经 Schema 规范化代理透传）完成 UE 资产勘察、蓝图与系统开发、编译及 PIE 验收，并自动协同已安装的 ue5-architecture 与 ue5-epic-cpp-standard（除 Autopilot 外零 Aura 额度消耗）。适用于 UE 开发与排错，不用于普通非 UE 软件开发。
---

# Unreal 5.9 本地开发工作流（UE 5.9 MCP 优先 + Aura 本地互补）

由当前 Antigravity 主模型（如 Neon）全程主导推理、编码与验证，开发与编译全部走本地 MCP（零 Aura 额度消耗）；**PIE 实机验收在「本地 `ue_ed` PIE 工具链」与「云端 Autopilot（`ue_ed.verification_agent`）」间按 Token Efficiency 与产出最大化自由择优**。

按需查阅的三份单一事实来源参考手册（平时零上下文占用，进入专项任务或查细节/坑点时按需读取）：
- UE 5.9 原生 `unreal_mcp` / `insights_mcp` 工具集与引擎内置 80+ 官方 Skill 路径：[UE 5.9 MCP 工具集速查手册](./references/ue5.9-mcp-toolsets.md)
- Aura 本地 `ue_ins`（53/53）与 `ue_ed`（107/107：106 本地零额度 + 1 按需云端 `verification_agent`）速查：[Aura 本地 MCP 工具速查手册](./references/aura-mcp-tools.md)
- 重叠能力选型矩阵、跨通道 7 条铁律、高危坑点自愈表与 8 套端到端 Playbook：[Aura 本地 MCP 与 UE 5.9 MCP 协同最佳实践指南](./references/mcp-best-practices.md)

---

## 0. 自动识别与协同已安装的 UE5 规范 Skills

进入设计或编码前，自动检查当前会话是否已安装 `ue5-architecture` 与 `ue5-epic-cpp-standard`（未安装时不阻塞）：

| 已安装 Skill | 自动触发场景 | 不自动触发（避免过度设计） | 与本 Skill 的协作顺序 |
| :--- | :--- | :--- | :--- |
| **`ue5-architecture`** | 新系统规划、Content 目录规划与资产归类、多 Actor/Component/Subsystem 职责边界、跨系统通信、DataAsset/DataTable 数据驱动、Blueprint → C++ 迁移、架构审查 | 普通语法解释、单点 Bug 修复、简单属性修改、仅添加日志 | **先设计**：先用只读 MCP 核实现状，再按 `ue5-architecture` 确定职责与目录方案 |
| **`ue5-epic-cpp-standard`** | 编写/修改/重构/Debug/Review UE C++（`.h`/`.cpp`、反射宏、UE API），或规划/命名/审查 Content 资产名称与前缀 | 不涉及资产命名的纯 Blueprint 节点微调或美术调整 | **定规范**：C++ 编码与资产命名严格遵守其规范与优先级，再经本地 MCP 落地、编译与 PIE 验收 |

> **项目级决策提醒**：新增 C++ 模块（`create_cpp_module`）须先按 `ue5-architecture` 说明理由与成本并经用户确认，绝不顺带新增。

---

## 1. UE 5.9 `unreal_mcp` 优先五大范式与 Aura 本地互补

本插件接入 4 个 MCP：`unreal_mcp`（UE 5.9 原生 `http://127.0.0.1:8000/mcp`）、`insights_mcp`（UE 5.9 原生 `UnrealInsightsMCP.exe -mcp-proxy`，纯本地 0 额度，含 `trace-live` 与 11 个分析工具集）、`ue_ins`（53/53）与 `ue_ed`（107/107，其中仅 `verification_agent` 为按需云端 Autopilot）。

**调度优先级**：凡 UE 5.9 原生提供的五大范式能力**一律优先用 `unreal_mcp`**，严格遵循 **`list_toolsets` → `describe_toolsets` → `describe_tools` → `call_tool`**（`insights_mcp` 为单数 `describe_toolset`），**严禁跳过 Schema 猜参数名**。

### 范式 A：Graph DSL —— 声明式蓝图/动画蓝图审查、整图编译与 Diff
- **工具**：普通/关卡蓝图用 `BlueprintToolsets.BlueprintDslToolset`，动画蓝图用 `AnimBlueprintToolset.AnimBlueprintDslToolset`；审查/对比用 `BlueprintDslToolset.Diff` 或 `editor_toolset.toolsets.blueprint_diff.BlueprintDiffTools`。
- **5 步闭环**：
  1. 首次编写前先读 `Docs`；
  2. 按作用域 `Read` 拿 `Revision`（大图必传 `GraphName/EntryName`）；
  3. 陌生节点用 `FindNodeReferences` + `Schema` 查规范引用与引脚，绝不用面板显示名；
  4. 小改动用 `Edit`（传最新 `Revision` 保布局），整入口重构用 `Write`（必限 `Scope`，删除用 `:!delete`）；独立行 `; 标题` 建持久化注释框，行尾 `; 说明` 写节点气泡；
  5. 声明型变更（变量/组件/函数/接口/Reparent/网络同步）先用 `BlueprintToolset` 完成后，逻辑改完再**统一调用一次 `CompileBlueprint`**。
- **高危防坑指针**：`Edit` 报 `full-rebuild path` 警告、含未解析节点导致 `Read` 拒读、清理孤立死节点、`RetargetNodeClass` 不支持 `K2Node_VariableGet` 等细则见 [协同最佳实践指南](./references/mcp-best-practices.md) 第 2 & 5 节。

### 范式 B：Asset to JSON / 结构化上下文地图
- **拓扑与依赖**：`EditorToolset.AssetToolset`（`FindAssets` / `GetDependencies` / `GetReferencers` / `ValidateAssets` / `FixUpRedirectors`）。
- **两段式属性读写**：`EditorToolset.ObjectToolset` 先 `ListProperties` 摸清路径与容器规模 → 按需 `GetPropertySchema` → `GetProperties` / `SetProperties` / `ResetProperties`。
- **专项结构视图**：UMG（`WidgetStaticAnalysisToolset`）、材质（`MaterialToolset`）、数据表/资产/结构/枚举（`DataAssetToolset` / `DataTableToolset` / `UserDefinedStructToolset` / `UserDefinedEnumToolset`）。跨 C++/BP 桥接 `UserDefinedEnum` 前必先调 `GetEnumerators` 核实字节索引。

### 范式 C：扩展领域工具集 + 先加载 UE 5.9 官方 Skills
- 进入 MetaSounds、Niagara、PCG、Sequencer/ControlRig、UMG/MVVM、TextureGraph、Mutable、Dataflow、C++ 编译排错、日志分析或包体裁剪任务前，先调 `ToolsetRegistry.AgentSkillToolset.GetSkills` 加载对应 UE 5.9 官方指南（路径清单见 [UE 5.9 工具集速查](./references/ue5.9-mcp-toolsets.md) 第 4 节）。注：当前 UE 5.9 `MetaSoundToolset.MetaSoundAuthoringToolset.*` 在 `call_tool` 侧存在 `Tool not found` 路由缺口，构图与修改回退至 `ue_ed.execute_unreal_python` + `MetaSoundEditorSubsystem`。
- **Audio Design、缺失音频全量审计与声画同步专项闭环**：凡涉及音频系统与混音调优，须按 [协同最佳实践指南](./references/mcp-best-practices.md) Playbook 7 执行「Submix/SoundClass 全量审计 + **全量缺失音频覆盖巡检**（遍历全部武器/角色/道具 `AnimMontage`、AnimBP 过渡 `AnimSequence`、CDO/配件数组与误裁蒙太奇，确保 0 静默/0 断槽）→ 声画同步（AV-Sync）全链路治理（仅裁剪单发瞬态 WAV 前导静音、**禁误剪烘焙多事件 Foley**、短音频全量 `PRIME_ON_LOAD`、骨骼关键帧 vs 音频瞬态对轨、`NotifyTriggerTime` 相对偏移续播与延迟停播防 ADS 切镜断音、**本地 1P 机械 Foley 走 2D 立体声防 `AudioVolume` 低通闷糊**、落地帧 `AnimNotify` 脚步门控与物理命中对轨）→ PIE 48 kHz 主总线录波 + 视觉对轨 → DSP 频谱/起振量化 + `read_file` 逐条直听 → 迭代复录至 **0 削波、0 缺失音频、零声画错位** 与 AAA 声学层级」。
- Fab 资源检索与安装优先走 `FabToolset.FabToolset`（报告必原样附带 `fabUrl`，仅在用户明确要求时安装）；其余专业领域直连对应原生 Toolsets（清单见速查手册第 3 节）。

### 范式 D：Python 自动化底座（确定性批处理与脚本沉淀）
- 对规则明确、重复性高或跨 >3 个资产的操作，通过 `editor_toolset.toolsets.python_scripting.PythonScriptingTools`（首次先 `read_me`，调用陌生 API 前先 `search_symbols`/`get_symbol`，`execute_python` 传 `CodeBlock` 对象）在编辑器内批处理并聚合返回结果，不靠 LLM 手工单步循环。详细入参/输出与 PIE Python 避坑见 [UE 5.9 工具集速查](./references/ue5.9-mcp-toolsets.md) 第 2.5 节。

### 范式 E：性能分析与 Insights MCP 三段式闭环
- **采集**：实时帧/GPU Pass/内存用 `PerfToolset.*`；长时 CSV 用 `ue_ed.*_profiler_capture` + `CsvProfilerToolset`；深度 `.utrace` 与实时会话控制直连 `antigravity-aura_insights_mcp`（`-mcp-proxy` 模式，`trace-live` → `trace_targets`/`trace_start`/`trace_stop`）。
- **分析与沉淀**：按需开启 `trace_open` 维度结合 C++/蓝图源码定位根因（完毕调 `trace_close` 释放内存），并将高频巡检阈值沉淀为团队可复用脚本（详见 [协同最佳实践指南](./references/mcp-best-practices.md) Playbook 5）。

### 与 Aura 本地 MCP（`ue_ins` / `ue_ed`）的互补分工
- **优先 Aura 本地（0 额度，完整 53 + 106 本地零额度 + 1 按需云端工具清单见 [Aura 速查手册](./references/aura-mcp-tools.md)）**：静默探活（`ue_ins.get_editor_status`）、一轮式 PIE 复合验证与录制（`run_verification_sequence` / `start_state_recording` / `survey_pie_scene` / `pie_scene_edit` / `render_widget` / `measure_image`）、Enhanced Input 查改、AutoUV/烘焙/本地法线、蓝图元数据 `specifiers` 与排布整理，以及 C++ 编译。
- **C++ 文件与编译分工**：源码用 Antigravity 原生文件工具读写；函数体调试热重载用 `ue_ed.trigger_live_coding`（UE 5.9 `LiveCodingToolset` 存在 `Tool not found` 路由问题）；**需跨重启持久落盘主 DLL，或改动头文件/反射宏/类布局/`.Build.cs` 时，必须调用 `ue_ed.rebuild_and_restart_editor`**。

---

## 2. 工程定位、并发冲突预检、路径核实与版本/归档管理

- **并发冲突预检（防 Aura 桌面端撞车）**：在执行任何 UE 写入、编译或 PIE 操作前，先执行 `node <antigravity-aura>/scripts/check-aura-conflict.mjs` 确认没有活跃的 Aura 桌面端竞争代理（`AuraClient/.../codex.exe` / `harness/autopilot/mcp_front.py`）；`mcp-schema-proxy.mjs` 也会在 `ue_ed` 写/PIE 调用前自动做 3 秒缓存拦截。若用户授权停止竞争任务，运行 `node <antigravity-aura>/scripts/check-aura-conflict.mjs --stop-agent-only` **仅清理竞争代理进程**，保留 `UnrealEditor.exe` 与被动守护进程不断连。
- 动手前先只读确认当前连接的实际 UE 工程（`ue_ins.get_editor_status` / `AssetToolset.GetAssetContentRoots`），不混淆不同工程的资产。
- 严格区分四类路径形态（规范软对象路径 `/Game/.../BP.BP`、`{"refPath": ...}` 包装对象、不带后缀的包路径、关卡蓝图 `:PersistentLevel.` 路径，详见 [协同最佳实践指南](./references/mcp-best-practices.md) 第 2 节第 3 条）；未实测读取的属性/连线一律标为未核实。
- **Git 管日常迭代（替代逐次手动备份）**：
  - 对已纳入 Git + 全量 Git LFS（推荐 Azure DevOps 免费无限 LFS 私有库）的 UE 工程，动手前先检查 `git status` 确保工作区干净或先建立安全点提交（`git commit`），**不再每次修改都手工拷入 `03_Backup`**；完成编译与 PIE 验收后再做清晰语义化提交；单人开发 `.gitattributes` 严禁加 `lockable`（防只读属性阻塞 UE Editor/MCP 保存）。
  - 新 UE 工程一键初始化：`& "<antigravity-aura>\scripts\init-ue-git-lfs.ps1" -ProjectDir "<UEProjectDir>" -InitialCommit`（可选 `-RemoteUrl "<AzureDevOpsGitUrl>" -Push`）。
- **网盘管大版本归档（干净目录快照）**：
  - 重要里程碑/版本封版时，确认 Git 工作区干净后执行：`& "<antigravity-aura>\scripts\archive-ue-milestone.ps1" -ProjectDir "<UEProjectDir>" -ArchiveRoot "E:\Unreal_Projects\00_项目备份" -Version "vX.Y" -Label "<milestone>" -CreateGitTag`；自动剔除 `Saved/`、`Intermediate/`、`DerivedDataCache/`、`Binaries/`、`.git/`，在 `E:\Unreal_Projects\00_项目备份\<ProjectName>\<ProjectName>_<Version>_<YYYYMMDD>_<Label>\` 生成含 `ARCHIVE_MANIFEST.txt` 的可恢复快照并更新 `ARCHIVE_INDEX.md`（详见 Playbook 8）。
- **`03_Backup` 兜底保留边界**：改动 **未纳入 Git 的资产 / 非 Git 工程、Aura 桌面应用或 Antigravity 插件/Skill/脚本/配置** 前，仍先备份受影响原文件至 `D:\02 GameDev\03_Backup\Aura\<月份>月\<task>\<timestamp>\`（时区 `Asia/Shanghai`，月份不补零），并记录原始绝对路径；**严禁放入会被扫描的 `Content/` 目录**。

---

## 3. 蓝图与 UE 5.9 编辑实战守则

- **Pure 节点防重复求值**：Pure 节点不缓存输出，多处复用时先存局部变量。
- **解耦防硬加载**：跨系统交互优先用 Blueprint Interface（`AddInterface` + DSL `message`），避免 Cast 到具体蓝图引入整条资源依赖链。
- **物理与编译前提**：开物理模拟/加冲量前确认组件 Mobility 为 `Movable`；新增组件/变量/签名变更在下次 `CompileBlueprint` 前不会同步到 CDO 与新实例；跨通道（UE 5.9 MCP ↔ Aura MCP）写同一资产前必先 `CompileBlueprint` + `SaveAsset`。
- **MPC 参数 GUID 铁律**：修改 `MaterialParameterCollection` 严禁整组重建覆盖既有参数 `id`（GUID），否则引用材质会失联退化为 `DefaultMaterial`（详见 [协同最佳实践指南](./references/mcp-best-practices.md) 第 2 节第 7 条）。
- **元数据与注释**：蓝图 Category/Tooltip 与 Graph DSL `; 中文标题` 注释框优先用中文简明写意图与副作用；用 Aura `edit_blueprint` 改 `specifiers` 时提供 `type_hints`。

---

## 4. 编译、回读与 PIE 实机验收闭环

- **编译与回读**：资产修改后执行 `CompileBlueprint` + `SaveAsset`（慢任务写操作串行执行）；C++ 交付前核实已通过 `rebuild_and_restart_editor` 落盘主 DLL；随后回读关键属性/DSL 并用 `Engine.LogSubsystem` 或 `get_unreal_output_logs` 检查警告与报错。
- **PIE 实机验收自由择优**（确保已落盘且退出旧 PIE）：
  1. **本地 PIE 代理（当前主模型驱动 `ue_ed` 本地 PIE 套件，0 额度）**：适合定点回归、数值/输入位移验证、逐像素调参、多轮启停 PIE。标准流：`start_pie` → `run_verification_sequence`（合并输入/等待/采样/抓帧）→ 按需 `measure_image` / `start_state_recording` / `record_burst` / `attach_pie_frames` / `ui_snapshot` → **`stop_pie`**（必确认 `is_pie_active: false`）。PIE 内按钮点击/下拉框选值优先配合 UE 5.9 `WidgetFinder` + `WidgetExecutor`（避免浮动 PIE 窗口未置前丢释放事件）。
  2. **云端 Autopilot（`ue_ed.verification_agent`，消耗 Aura 额度）**：适合长链路自主探索 Playtest、多阶段玩法综合验收或需要独立 `<Video>` 录像报告。严格遵守调用前规则（不提前截 PIE/编辑器图防 4 MB 超限、不手动切关卡改传 `relevant_data.level_name`、仅传已确认事实、运行至 `LogAuraGamerMedia: Recording stopped` 前禁止并发写工程或手工键鼠测试）；遇额度/限额/桥接异常立即自动回退本地 PIE 代理。
  3. **补充回退**：仅在需要 `RewindDebuggerToolset` / `UMGDebuggerSubsystem` / `CommonUIToolset` 或 `ue_ed` 不可用时使用 UE 5.9 原生 PIE 工具。
  4. **音频实机录波、声画对轨与听感闭环**：音频改动不满足于日志打印或截图，必须通过主总线 WAV 录波（自动开启 `au.DisableAppVolume 1`）+ PIE 视觉帧/状态对轨 + `numpy`/DSP 频谱与起振误差体检 + `read_file` 直接听音迭代验收（详见 Playbook 7）。
- **如实分层交付**：默认中文先给结论，再列资产路径、回读值、编译状态、PIE 实测结果与 Git 提交/安全点（或兜底备份/大版本归档路径）；严格区分 **工具返回成功 / 回读一致 / 编译通过 / PIE 实测通过**，未实测项明确标注。

---

## 5. 实践改进上报与持续迭代闭环

在开发、调试或验收过程中，只要实际遇到以下任一可改善项，**必须在本次交付末尾单列 `## Skill 与工具流程改进建议` 小节主动上报**（与同会话触发的其他自定义 Skill 合并到同一小节；若本次执行完全顺畅、无真实痛点则省略，绝不硬凑）：

- **工具缺陷 / 异常**：MCP 工具报错、超时、行为与描述不符、返回值残缺、或两套 MCP 结果不一致。
- **Schema / 文档偏差**：`SKILL.md` 或三份 `references/` 中的工具名、参数名、路径格式、选型顺序或引擎行为与实测不符。
- **流程绕路 / 效率瓶颈**：为完成常见目标被迫绕多步弯路、反复试错、或上下文/往返明显偏高。
- **Skill 缺口 / 新坑点沉淀**：新踩出的 UE 5.9 / Graph DSL / Aura 本地 MCP 陷阱，或值得沉淀为 Playbook 的高频套路；若属架构设计、BP → C++ 迁移或 C++ 编码规范坑点，同时提议跨插件沉淀到 `ue5-architecture` / `ue5-epic-cpp-standard`。
- **零额度边界异常**：发现任何未屏蔽的本地工具意外触发云端调用、鉴权拦截或额度提示。

### 上报格式（每条精简 3～4 行，基于本次实测事实）
1. **类型与对象**：`[工具缺陷 / Schema偏差 / 流程绕路 / Skill缺口 / 新坑点 / 跨Skill协同 / 额度边界]` + 具体 MCP 工具名或 Skill 文件路径与章节。
2. **实测现象与根因**：原样摘录关键报错、参数差异或绕路步骤（明确区分实测事实与合理推断）。
3. **可落地改进建议**：指明建议改哪份文件的哪条规则，或工具端需要什么修复。

### 持续迭代闭环流程（5 步闭环）
1. **实践观察**：执行任务时留心上述偏差、绕路与新坑点，记录实测证据。
2. **分级处置**：
   - **已实测确认的新坑点、参数/Schema 偏差与文档缺口**：默认**无需先确认**，直接按第 3～4 步自动完成「备份 → 精准落地 → 同步并推送 Git 仓库」，并在回复末尾 `## Skill 与工具流程改进建议` 中汇报已落地的变更路径与 Commit；
   - **规则大改、结构性重构或插件脚本/MCP 配置改动**：先在交付末尾按格式上报待用户确认，未经同意不擅自改动。
3. **备份与落地**：先按第 2 节备份受影响原文件到 `D:\02 GameDev\03_Backup\Aura\<月份>月\<task>\<timestamp>\`，再做最小精准更新并完成静态校验（链接/JSON/计数）。
4. **同步本机 Git 仓库**：落地已安装目录后，同步复制到本机源码仓库（`D:\02 GameDev\02 AI Agent\Antigravity-Aura`，公开仓库注意脱敏）并提交推送（`git add / commit / push`）。
5. **下次实战复验**：在后续真实任务中核验该改进是否彻底消除痛点或引入新问题，未完全解决则继续迭代。

完整上报模板、自检维度与改进落点映射见 [Aura 本地 MCP 与 UE 5.9 MCP 协同最佳实践指南](./references/mcp-best-practices.md) 第 6 节。
