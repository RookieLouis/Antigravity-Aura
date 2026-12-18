---
name: unreal-workflow
description: 在 Antigravity 中优先使用 UE 5.9 原生 unreal_mcp（Graph DSL 整图编译、Asset/Object 结构化 JSON、MetaSounds/Niagara/PCG/Networking/StateTree/UMG-MVVM 等扩展工具集及引擎内置官方 Skills）配合 Aura 本地 ue_ins / ue_ed（经 Schema 规范化代理透传）完成 UE 资产勘察、蓝图与系统开发、编译及本地 PIE 验收，并自动协同已安装的 ue5-architecture 与 ue5-epic-cpp-standard（除 Autopilot 外零 Aura 额度消耗）。适用于 UE 开发与排错，不用于普通非 UE 软件开发。
---

# Unreal 5.9 本地开发工作流（UE 5.9 MCP 优先 + Aura 本地互补）

由当前 Antigravity 模型（推荐 Gemini 4 Neon）全程主导推理、编码与验证，全部使用本地 MCP 完成，**除用户明确要求长时自主 Playtest 使用 Autopilot 外，零 Aura 额度消耗**。

按需查阅的三份专项参考手册（平时不占上下文，进入专项任务或跨 MCP 协作时按需读取）：
- UE 5.9 原生 `unreal_mcp` 工具集与引擎内置 80+ 官方 Skill 路径：[UE 5.9 MCP 工具集速查手册](./references/ue59-mcp-toolsets.md)
- Aura 本地 `ue_ins`（53/53 可调）与 `ue_ed`（106/106 可调）速查与 PIE 套路：[Aura 本地 MCP 工具速查手册](./references/aura-mcp-tools.md)
- 双套 MCP 重叠能力选型矩阵、跨通道防踩坑铁律、Token 优化与 5 套实战 Playbook：[Aura 本地 MCP 与 UE 5.9 MCP 协同最佳实践指南](./references/mcp-best-practices.md)

---

## 0. 自动识别与协同已安装的 UE5 规范 Skills

进入实际设计或编码前，自动检查当前会话可用技能列表中是否已安装 `ue5-architecture` 与 `ue5-epic-cpp-standard`（通常来自 `antigravity-ue5-skills` 插件；未安装时不阻塞）：

| 已安装 Skill | 自动触发场景 | 不自动触发（避免过度设计） | 与本 Skill 的协作顺序 |
| :--- | :--- | :--- | :--- |
| **`ue5-architecture`** | 新系统规划、Content 目录规划与资产归类、多个 Actor/Component/Subsystem 职责边界、跨系统通信（Interface / Delegate / Mediator）、DataAsset/DataTable 数据驱动、Blueprint → C++ 迁移、架构审查 | 普通语法解释、单点 Bug 修复、简单属性修改、仅添加日志 | **第一步（先设计）**：先用本 Skill 的只读 MCP 核实现状，再按 `ue5-architecture` 确定职责分工与目录方案 |
| **`ue5-epic-cpp-standard`** | 编写/修改/重构/Debug/Review UE C++（`.h`/`.cpp`、`UCLASS`/`USTRUCT`/`UPROPERTY`/`UFUNCTION`、UE API），或规划/命名/审查 UE Content 资产名称与前缀 | 不涉及资产命名的纯 Blueprint 节点配置或美术微调 | **第二步（定规范）**：C++ 编码与资产命名严格遵循其规范与优先级；随后由本 Skill 经本地 MCP 落地、编译并 PIE 验收 |

> **项目级决策提醒**：新增 C++ 模块（`create_cpp_module`）属于项目级决策，先按 `ue5-architecture` 说明理由和成本，经用户确认后再执行，绝不顺带新增。

---

## 1. 核心架构升级：UE 5.9 `unreal_mcp` 优先三大范式

本插件接入 3 个纯本地 MCP：`unreal_mcp`（UE 5.9 原生 `http://127.0.0.1:8000/mcp`）、`ue_ins`（Aura 本地只读，53/53 工具）与 `ue_ed`（Aura 本地编辑与 PIE 验证，106/106 工具；两者均经 `scripts/mcp-schema-proxy.mjs` 规范化透传并屏蔽全部云端 `*_agent`、云端生成工具及离线不可用的 `"route": "epic"` 代理存根）。

**调度优先级**：凡 UE 5.9 `unreal_mcp` 原生提供的三大升级能力，**一律优先调用 `unreal_mcp`**，速度更快、事务更可靠、上下文更省；严格遵守 **`list_toolsets` → `describe_toolsets` → `describe_tools` → `call_tool`**，**严禁跳过 `describe_tools` 猜参数名**。

### 范式 A：Graph DSL —— 从“逐个搭节点”升级为“整图事务编译”
- **蓝图 & 关卡蓝图**：优先使用 `BlueprintToolsets.BlueprintDslToolset`（支持普通蓝图及关卡蓝图 `<MapPath>.<MapName>:PersistentLevel.<MapName>`）。
- **动画蓝图**：优先使用 `AnimBlueprintToolset.AnimBlueprintDslToolset`（AnimGraph、状态机、过渡规则）。
- **标准 5 步闭环**：
  1. **首次编写前必读语法**：调用 `BlueprintDslToolset.Docs`（或 `AnimBlueprintDslToolset.Docs`）。
  2. **按作用域读图拿 `Revision`**：调用 `Read`，大图务必传入 `GraphName/EntryName` 精准读单条事件链/函数（仅需坐标时才设 `bIncludePositions`）。
  3. **查节点与引脚不靠猜**：陌生节点先用 `FindNodeReferences` 查规范引用（`Owner.Member` / `self.Member` / `|MakeArray` 等，绝不用面板显示名），再用 `Schema` 或 `BlueprintToolset.GetNodeTypePins` 查引脚。
  4. **事务性文本修改**：
     - 小改动用 `Edit`（传入最新 `Revision` 做精确局部替换，未动语句保留原节点与布局，解析失败自动回滚）。
     - 整入口重构或新建逻辑用 `Write`（**务必限定到目标 `GraphName/EntryName` 作用域**，避免重排无关事件链；删除顶层入口或锚定节点用 `:!delete` tombstone）。
     - **持久化中文注释**：独立行 `; 标题` 会生成真实注释框，语句行尾 `; 说明` 会写入该节点的注释气泡。
  5. **收尾统一编译一次**：先用 `BlueprintToolsets.BlueprintToolset` 处理声明型结构（新增变量/组件/函数图/事件/Dispatcher/Timeline/接口/Reparent/网络同步），再用 Graph DSL 填逻辑体，**所有逻辑改动完成后再统一调用 `CompileBlueprint`**。
- 仅在 Graph DSL 明确不支持某类特殊节点/操作时，才回退到单节点工具（`BlueprintToolset` 或 Aura `unreal_editor`）。

### 范式 B：Asset to JSON / 结构化上下文地图
- **项目拓扑地图（先看全局再深入）**：用 `EditorToolset.AssetToolset` 的 `FindAssets`、`GetDependencies`、`GetReferencers`、`GetAssetClass`、`GetAssetTags`、`GetMetadataTags`、`ValidateAssets` 摸清资产引用网，不盲猜路径。
- **任意 UAsset / Blueprint CDO / 组件 / Actor → 结构化 JSON**：
  1. 先调 `EditorToolset.ObjectToolset.ListProperties` 获取轻量点分属性树和数组/Map 占用规模；
  2. 需要精确类型与说明时再调 `GetPropertySchema` 拉取目标子树的 **JSON Schema**；
  3. 用 `GetProperties` / `SetProperties` / `ResetProperties` 做结构化 JSON 批量读写。
- **领域结构化视图与 Diff**：
  - 蓝图对比：`BlueprintDslToolset.Diff` 或 `editor_toolset.toolsets.blueprint_diff.BlueprintDiffTools`
  - UMG 静态拓扑：`WidgetStaticAnalysisToolset`（`DescribeWidget`、`GetWidgetConnectionMap`、`GetViewModelConnectionMap`、`TraceWidgetPropertyOverrides`）
  - 材质表达式与统计：`EditorToolset.MaterialToolset`（`GetExpressions`、`GetStatistics`、`DiffMaterial`）
  - 数据资产与表：`DataAssetToolset`（带 Diff）、`DataTableToolset`、`CurveTableToolset`、`UserDefinedStructToolset`、`UserDefinedEnumToolset`
- **跨多资产批量操作与聚合降噪**：遇到批量创建/修改多个资产或需要过滤超大查询结果时，使用 `editor_toolset.toolsets.python_scripting.PythonScriptingTools` 在单段编辑器 Python 中调用 `call_tool` 串联处理并只返回聚合结果。

### 范式 C：扩展领域工具集 + 先加载 UE 5.9 内置官方 Skills
- **先查引擎自带官方 Skill**：UE 5.9 内置了 80+ 份官方领域 Skill，进入 MetaSounds、Niagara、PCG、Sequencer/ControlRig、UMG/MVVM、TextureGraph、Mutable、Dataflow、C++ 编译排错、日志分析或包体裁剪任务前，先调 `ToolsetRegistry.AgentSkillToolset.ListSkills` 或 `GetSkills({skillPaths: [...]})` 加载对应官方指南（高频路径见 [速查手册](./references/ue59-mcp-toolsets.md)）。
- **直连领域工具集（全部 0 Aura 额度）**：
  - **MetaSounds**：`MetaSoundDiscoveryToolset` → `MetaSoundInspectionToolset` → `MetaSoundAuthoringToolset`（列表批量构图）
  - **Niagara**：`NiagaraToolset_System` / `NiagaraToolset_Component` / `NiagaraToolset_Blueprint` / `NiagaraToolset_Assets` / `NiagaraToolset_Info`
  - **PCG**：`PCGToolset`、`PCGSpatialToolset`（`RunPCGInstantGraph` 即时空间批处理）、`PCGEditor.PCGEditorSubsystem`
  - **Networking / Replication**：`BlueprintToolset`（`SetVariableReplication` 支持 `REP_NOTIFY` 自动生成 `OnRep_`、`SetEventReplication` 配 RPC、`SetClassSettings`）+ `ObjectToolset` 读写复制属性 + `RewindDebuggerToolset` 排查网络/状态回放
  - **AI / Gameplay / UI / 动画 / 性能**：`StateTreeToolset`、`BehaviorTreeToolset`、`EnvironmentQueryToolset`、`GASToolsets.*`、`GameplayTagsToolset`、`NavMeshToolset`、`WidgetBlueprintEditorSubsystem`、`MVVMToolset`、`CommonUIToolset`、`ControlRigTools`、`IKRigEditor.*`、`PerfToolset.*`、`SceneCaptureToolset`、`LiveCodingToolset`、`AutomationTestToolset`、`Engine.ConsoleSubsystem`、`Engine.LogSubsystem`

### 与 Aura 本地 MCP（`ue_ins` / `ue_ed`）的互补分工
- **优先使用 Aura 本地工具的场景（同样 0 额度，完整 53 + 106 可调工具清单与组合套路见 [Aura 本地 MCP 工具速查手册](./references/aura-mcp-tools.md)）**：
  - 编辑器存活检查：`ue_ins.get_editor_status`
  - 一轮式 PIE 复合验证与轨迹录制：`ue_ed.run_verification_sequence`、`start_state_recording` / `stop_state_recording`、`survey_pie_scene`、`pie_scene_edit`、`render_widget`、`measure_image`、`get_objects_verification_screenshot`
  - 蓝图/输入快速查改：`ue_ed.get_input_mapping_context_keys`、`add_input_action_to_mapping_context`、`get_blueprint_component_properties`、`edit_blueprint`、`tidy_blueprint_graph`
  - 全量 C++ 重编重启编辑器：`ue_ed.rebuild_and_restart_editor`
  - 补充查阅 Aura 内置指南：`fetch_*_best_practices` / `fetch_understandings`
- **C++ 与文本文件**：直接用 Antigravity 原生文件工具读写，热重载用 `LiveCodingToolset`（或 `trigger_live_coding`）。

---

## 2. 工程定位、路径核实与修改前备份

- 开始前先确认当前连接的实际 UE 工程（`get_editor_status` / `EditorAppToolset.GetOpenAssets` / `AssetToolset.GetAssetContentRoots`），切勿混淆不同工程的资产或历史路径。
- 资产一律使用规范软对象路径（如 `/Game/Folder/BP_Name.BP_Name`）；关卡蓝图用 `<MapPath>.<MapName>:PersistentLevel.<MapName>`；插件资产先核实挂载点。未实测读取到的属性、默认值或连线必须标为未核实，不从文件名推断逻辑。
- **修改前必须备份**：改动 UE 资产、C++ 源码或工程配置前，将本次受影响的原文件（含 `.uasset` 及配套文件；影响面不确定时备份相关子目录）备份到：
  `D:\02 GameDev\03_Backup\Aura\<月份>月\<task>\<timestamp>\`
  （时区 `Asia/Shanghai`，月份不补零，目录不存在时先创建），并在备份目录记录原始绝对路径。**严禁将备份放进会被资产注册表扫描的 `Content` 目录。**

---

## 3. 蓝图与 UE 5.9 编辑实战守则

- **Pure 节点防重复求值**：Pure 节点输出不缓存，连接多处会重复计算；多次复用时先存局部变量。
- **解耦防硬加载**：Cast 到具体蓝图会形成硬加载依赖，跨系统交互优先使用 Blueprint Interface（`BlueprintToolset.AddInterface` + DSL `message` 调用）。
- **物理与组件前提**：启用物理模拟或施加冲量前确认组件 Mobility 为 `Movable`；新增组件、变量或签名变更在下次 `CompileBlueprint` 前不会同步到 CDO 与新生成实例。
- **元数据与中文注释**：蓝图变量 Category / Tooltip 与函数注释优先用中文简明说明用途、触发时机和副作用；Graph DSL 逻辑块用 `; 中文标题` 建注释框提升可读性；使用 Aura `edit_blueprint` 修改元数据 `specifiers` 时明确给出 `type_hints`。

---

## 4. 编译、回读与本地 PIE 验收闭环

- **编译与日志检查**：资产修改后执行 `CompileBlueprint` + `SaveAsset`（C++ 改动执行 Live Coding），随后用 `ObjectToolset.GetProperties` / `BlueprintDslToolset.Read` 回读关键变化，并用 `Engine.LogSubsystem`（或 `get_unreal_output_logs`）检查警告与报错。
- **本地 PIE 实机验收（0 Aura 额度）**：涉及移动（如 WASD）、输入映射、镜头/武器/特效位置、碰撞触发或 UI 交互的修改，编译后直接跑本地 PIE 验收：
  - 可用 UE 5.9 原生组合：`EditorAppToolset.StartPIE` → `InputToolset.ApplyInput` → `SceneCaptureToolset.CaptureGameViewport` / `UMGDebuggerSubsystem` / `CommonUIToolset` / `RewindDebuggerToolset` → `StopPIE`；
  - 或用 Aura 本地组合：`start_pie` → `run_verification_sequence` / `inject_input_action` / `simulate_key_press` → `get_player_transform` / `capture_pie_frame` / `ui_snapshot` → `stop_pie`。
- **Autopilot 边界**：仅在用户明确要求长时间自主探索或录像 Playtest 时，提示使用 Aura Autopilot；Autopilot 或 PIE 录制运行期间严禁并发写入 UE 工程。
- **如实分层交付**：默认中文交付，先给结论，再列出资产路径、回读值、编译状态、PIE 实测结果与备份路径；严格区分 **工具返回成功 / 回读一致 / 编译通过 / 本地 PIE 实测通过**，未实测项明确标注。面向 Aura 开发者的报告按约定使用英文并打包相关证据。

---

## 5. 工具与流程问题上报（持续迭代闭环）

在开发、调试或验收过程中，只要实际遇到以下任一情况，**必须在本次交付末尾单列 `## 工具与流程改进建议` 小节主动上报**（若本次执行完全顺畅、无真实痛点则省略，绝不硬凑）：

- **工具缺陷 / 异常**：MCP 工具报错、超时、行为与描述不符、返回值残缺、或两套 MCP 结果不一致。
- **Schema / 文档偏差**：`SKILL.md` 或三份 `references/` 中的工具名、参数名、路径格式、选型顺序或引擎行为与实测不符。
- **流程绕路 / 效率瓶颈**：为完成一个常见目标被迫绕了多步弯路、反复试错、或上下文/往返明显偏高。
- **Skill 缺口 / 新坑点沉淀**：新踩出的 UE 5.9 / Graph DSL / Aura 本地 MCP 陷阱，或值得新增为固定 Playbook 的高频套路。
- **零额度边界异常**：发现任何未屏蔽的本地工具意外触发云端调用、鉴权拦截或额度提示。

### 上报格式（每条精简 3～4 行，必须基于本次实测事实）
1. **类型与对象**：`[工具缺陷 / Schema偏差 / 流程绕路 / Skill缺口 / 新坑点 / 额度边界]` + 具体 MCP 工具名或 Skill 文件路径与章节。
2. **实测现象与根因**：发生了什么（原样摘录关键报错、参数差异或绕路步骤；明确区分已验证事实与合理推断）。
3. **可落地改进建议**：指明建议改哪份文件（`mcp_config.json` / `rules/AGENTS.md` / `SKILL.md` / 三份 `references/` 之一）的哪条规则，或工具侧需要什么修复；**先上报待用户确认，未经同意不擅自改动插件或工具源码**。

完整上报模板、自检维度与改进落点映射见 [Aura 本地 MCP 与 UE 5.9 MCP 协同最佳实践指南](./references/mcp-best-practices.md) 第 6 节。
