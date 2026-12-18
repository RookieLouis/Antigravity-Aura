# Aura 本地 MCP 与 UE 5.9 MCP 协同最佳实践指南

> 本手册作为 `unreal-workflow` 的第三份按需参考文档，聚焦 **如何在 Gemini 4 Neon 主导下，把 UE 5.9 原生 `unreal_mcp`、Aura 本地 `ue_ins` / `ue_ed` MCP（经 `scripts/mcp-schema-proxy.mjs` 全量解锁）以及已安装的 `ue5-architecture` / `ue5-epic-cpp-standard` 规范 Skill 配合到极致**，做到：**选型不纠结、跨通道不撞车、上下文省 token、除 Autopilot 外 0 Aura 额度消耗**。
>
> 具体工具名清单另见：[UE 5.9 MCP 工具集速查手册](./ue59-mcp-toolsets.md) 与 [Aura 本地 MCP 工具速查手册](./aura-mcp-tools.md)。

---

## 1. 重叠能力选型决策矩阵（同一件事两套都能做，到底选谁？）

| 任务领域 | 第一顺位（首选） | 互补 / 兜底 | 选型理由 |
| :--- | :--- | :--- | :--- |
| **蓝图逻辑读/改** | UE 5.9 `BlueprintDslToolset`（`Read` / `Edit` / `Write`） | Aura `unreal_editor` 细粒度节点/子图工具 | Graph DSL 整图/单入口事务性编译，一次成型、自动回滚且保留原布局；Aura 补足 `tidy_blueprint_graph` / `collapse_graph` 等快捷整理 |
| **动画蓝图（AnimBP）** | UE 5.9 `AnimBlueprintDslToolset` | Aura `get_asset_meta` | 原生支持 AnimGraph、状态机、过渡规则的 DSL 读写 |
| **蓝图结构、元数据与网络同步** | UE 5.9 `BlueprintToolset`（变量/函数/接口/Reparent/RPC/`REP_NOTIFY`） | Aura `edit_blueprint` | `BlueprintToolset` 完整覆盖 `SetParent`、`SetVariableReplication`（自动建 `OnRep_`）与 `SetEventReplication`；改变量 `specifiers`（Category/Tooltip）可用 Aura `edit_blueprint`（配 `type_hints`） |
| **项目资产地图与对象属性 JSON** | UE 5.9 `AssetToolset` + `ObjectToolset`（`ListProperties` → `GetPropertySchema` → `Get/SetProperties`） | Aura `ue_ins.query_unreal_project_assets` / `get_asset_meta` / `get_asset_structs` / `get_blueprint_material_properties` / `ue_ed.get_blueprint_component_properties` | UE 5.9 提供完整引用拓扑 + JSON Schema 读写；查蓝图组件/材质属性、嵌套结构体或关键词速查可用 Aura 互补 |
| **材质与材质实例** | UE 5.9 `MaterialToolset` / `MaterialInstanceToolset` | Aura `create_edit_material`（先 `fetch_material_best_practices`） | UE 5.9 自带表达式图查询、统计与 `DiffMaterial`；Aura 封装了按操作派发的快捷编辑 |
| **UMG / MVVM / CommonUI** | **编辑与静态分析**：UE 5.9 `WidgetBlueprintEditorSubsystem` + `WidgetStaticAnalysisToolset` + `MVVMToolset` + `CommonUIToolset`<br>**视觉与活体回归**：Aura `render_widget` + `ui_snapshot` + `ui_wait_for` + `ui_perform` | 互为补充 | UE 5.9 强在静态绑定图、MVVM 与 CommonUI 焦点路由；Aura 强在无 PIE 离屏渲染与 PIE 内低开销 Slate 自动化 |
| **MetaSounds / Niagara / PCG / StateTree / Sequencer / ControlRig / IKRig** | UE 5.9 对应原生 Toolsets + 引擎内置 `AgentSkillToolset` | Aura `lock_vfx_plan` / `lock_edit_plan` / `fetch_niagara_skill` / `fetch_audio_skill` | UE 5.9 工具粒度和官方技能覆盖最全（如 Niagara 46 工具、PCG 75 工具、StateTree 49 工具、MetaSound 列表批建） |
| **关卡 Actor 读写** | 编辑态：UE 5.9 `LevelToolset` / `ActorToolset` / `WorldPartitionBlueprintLibrary`<br>PIE 活体场景：Aura `survey_pie_scene` / `pie_scene_edit` | 互为补充 | 编辑态全走 UE 5.9 原生工具（Aura 的 `find_level_actors`/`edit_level_actors` 属 `epic_tools_disabled` 已屏蔽）；PIE 运行时批改用 Aura `pie_scene_edit` |
| **UV 展开、贴图烘焙与本地法线** | Aura `check_uv_mapping` / `auto_uv` / `bake_*` / `derive_normal_map` | UE 5.9 `StaticMeshToolset` / `TextureToolset` | Aura 封装了完整的 Modeling Mode AutoUV + Bake 与纯本地无 AI 法线派生 |
| **PIE 实机自动化验收与视觉测量** | Aura `run_verification_sequence`、`survey_pie_scene`、`inject_input_action`、`start_state_recording`、`start_pie_recording` / `record_burst`、`capture_pie_frame`、`measure_image` | UE 5.9 `EditorAppToolset` + `InputToolset` + `SceneCaptureToolset` + `RewindDebuggerToolset` | Aura 一轮复合验证与像素测量省往返；UE 5.9 强在 Rewind Debugger 时间轴与 Visual Logger 回放 |
| **编辑器 Python 批处理** | 跨多资产串联与大结果聚合：UE 5.9 `PythonScriptingTools`（脚本内直接调 `call_tool`） | 单步只读/写入：Aura `ue_ins.execute_unreal_python_readonly` / `ue_ed.execute_unreal_python` | `PythonScriptingTools` 把几十次 MCP 往返压缩为 1 次并在进程内过滤降噪；轻量只读探查也可直接用 Aura `execute_unreal_python_readonly` |
| **C++ 源码与编译** | 读写代码：Antigravity 原生文件工具<br>函数体热重载：UE 5.9 `LiveCodingToolset`（或 `trigger_live_coding`）<br>头文件反射/ABI 改动：Aura `rebuild_and_restart_editor` | Aura `create_cpp_module` / `recompile_unreal_project` | 避免通过带 UI 确认弹窗的 MCP 写源码；大改动直接冷重编重启更稳 |
| **性能分析** | 实时帧/GPU Pass 树/CSV 读取：UE 5.9 `StatsToolset` + `GpuProfilerToolset` + `CsvProfilerToolset` + `MemoryToolset` | 长时 CSV 录制与统计汇总：Aura `start_profiler_capture` / `stop_profiler_capture` / `analyze_profiler_capture` | UE 5.9 覆盖实时单帧与逐帧 CSV 读取（Aura 的 `sample_frame_stats`/`inspect_profiler_capture` 属 `epic_tools_disabled` 已屏蔽） |
| **知识库与官方指南** | **先查** UE 5.9 `ToolsetRegistry.AgentSkillToolset`（80+ 引擎官方 5.9 Skills） | **再补** Aura `fetch_*_best_practices` / `fetch_understandings` | UE 5.9 内置 Skill 与当前引擎 API 100% 对齐，Aura 指南补充实战坑点与 Python 惯用法 |

---

## 2. 跨 MCP 协作 6 条铁律（防脏状态、防锁死、防翻车）

1. **跨通道切换写同一资产前，必须先编译并保存**
   - 切忌刚用 UE 5.9 `BlueprintDslToolset.Edit` 改完蓝图还没编译落盘，转头又用 Aura `edit_blueprint` 改同一个蓝图（反之亦然）。
   - 切换 MCP 通道前统一执行 `CompileBlueprint` + `SaveAsset`（或 Aura `compile_blueprint`，零错误编译自动保存），保证两边读到的都是同一份已提交状态。

2. **PIE 态与编辑态严格隔离，结束必须 `stop_pie`**
   - PIE 运行期间，禁止调用资产/关卡持久化写入工具；需要临时调 PIE 场景只用 `pie_scene_edit`。
   - 无论验收通过还是中途报错，退出前务必确认 `is_pie_active` 为 `false`（必要时调用 `stop_pie`），否则后续蓝图/关卡编辑工具会被编辑器拒绝。

3. **四类路径与参数形态严格区分，绝不混传**
   - **规范软对象路径**：`/Game/Folder/BP_Foo.BP_Foo`（`BlueprintDslToolset.Read`、`get_asset_meta` 等）
   - **软路径对象包装**：`{"refPath": "/Game/Folder/BP_Foo.BP_Foo"}`（UE 5.9 `ObjectToolset`、`BlueprintToolset`、`AssetToolset.FindAssets.filter.assetType` 等要求对象而非裸字符串！）
   - **包路径（无 `.AssetName`）**：`/Game/Folder/BP_Foo`（Aura `get_blueprint_properties` 的 `soft_path_from_project_root` 等明确要求不带后缀）
   - **关卡蓝图路径**：`<MapPath>.<MapName>:PersistentLevel.<MapName>`（如 `/Game/Maps/Arena.Arena:PersistentLevel.Arena`，Graph DSL 专用）
   - **磁盘绝对路径**：`E:\Unreal_Projects\...\Content\...uasset`（只用于本机文件备份和原生代码读写，绝不传给 UE 资产工具）

4. **Schema 先行，严禁盲猜参数**
   - 调用 UE 5.9 `unreal_mcp` 严格按 `list_toolsets` → `describe_toolsets` → `describe_tools` → `call_tool`。
   - 调用 Aura Lazy MCP 工具前，先读 `~/.gemini/antigravity/mcp/antigravity-aura_<ue_ins|ue_ed>/<tool>.json` 核对参数名与枚举值。

5. **Graph DSL 严守“小作用域 + 增量 Edit + 统一编译”**
   - 读大图优先按单入口 `Scope`（`EventGraph/EntryName`）读；小修改优先用 `Edit`（传最新 `Revision`）保原布局；即使整段重写用 `Write`，也要限定到目标入口 `Scope`，不要无作用域全图重排。
   - 一次逻辑任务内的所有声明（变量/函数/接口）与图体改动全部完成后，最后统一 `CompileBlueprint` 一次。

6. **零额度与备份红线不妥协**
   - 修改任何 `.uasset` / 源码 / 配置前，先备份受影响文件到 `D:\02 GameDev\03_Backup\Aura\<月份>月\<task>\<timestamp>\`（绝不放进 `Content/`）。
   - 绝不试图绕过 `AURA_MCP_HIDDEN_TOOLS` 调用云端付费代理，也绝不绕过 Aura 宿主鉴权强连内部私有端点；Autopilot 运行期间禁止对同一工程执行任何写入。

---

## 3. Token 与执行效率优化实践

- **属性勘察两段式**：永远先调轻量的 `ObjectToolset.ListProperties` 看属性路径与数组/Map 元素数，再针对具体 `Root` 路径按需调 `GetPropertySchema` 或 `GetProperties`；绝不对复杂 Actor/蓝图整对象无过滤拉全量 Schema。
- **蓝图探索先目录后入口**：先 `BlueprintToolset.ListGraphs` / `ListEvents` / `ListFunctions`（或 `get_asset_meta`）锁定目标函数/事件，再按 `GraphName/EntryName` 精准读 DSL，避免一次把几千行 EventGraph 灌进上下文。
- **PIE 验证合并往返**：能用一次 `run_verification_sequence` 跑完的“输入 → 等待 → 读状态 → 抓帧”，就不要拆成 6 次串行工具调用。
- **结构优先于截图**：验 UMG 优先用 `ui_snapshot`（轻量文本树+几何）；验位移/朝向/状态优先用 `get_player_transform` / `start_state_recording`；只有在验渲染效果、材质亮度、遮挡、准星/激光偏移时才抓帧并配合 `measure_image` 量化，录屏后用 `attach_pie_frames` 按需抽关键帧。
- **批量操作下沉到编辑器内 Python**：涉及超过 3 个资产的批量排查或同构修改，用 UE 5.9 `PythonScriptingTools` 写一段短脚本在编辑器内部调 `call_tool` 完成，并只把精简 JSON 汇总返回给模型。
- **静默探活**：确认编辑器连接优先用 `get_editor_status`（零副作用），需要读取当前选中项时才调用 `get_unreal_context`（后者可能导出预览截图）。

---

## 4. 五套端到端“黄金组合拳”Playbook

### Playbook 1：角色输入 / 移动失灵（如 WASD 无响应）
1. **静默摸底**：`ue_ins.get_editor_status` → `AssetToolset.FindAssets` 找角色蓝图、PlayerController、IMC → `ue_ed.get_input_mapping_context_keys` 查键位与 Modifier → `BlueprintDslToolset.Read` 按入口读 `EnhancedInput|` 与 `BeginPlay`（确认是否调用了 `AddMappingContext`）。
2. **PIE 二分定因**：`start_pie` → `get_player_transform` 记初始坐标 → 依次测 `simulate_key_press("W")` 与 `inject_input_action(IA_Move)` + UE 5.9 `SlateDebugger.SlateDebuggerSubsystem` / `CommonUIToolset` 查焦点路由：
   - 两者都不动 → 移动逻辑 / CharacterMovement / Pawn 占有（Possess）有问题；
   - `inject_input_action` 能动但 `simulate_key_press` 不动 → IMC 未添加到子系统、键位映射错、或 UI / `SetInputModeUIOnly` 抢走了键盘焦点。
   - 测完立即 `stop_pie`。
3. **备份、修复与回归**：备份 `.uasset` → 用 `BlueprintDslToolset.Edit` 修逻辑或 `ue_ed.add_input_action_to_mapping_context`（先调 `fetch_enhanced_input_skill`）补映射 → `CompileBlueprint` + `SaveAsset` → `run_verification_sequence` 实测按 W 前后位移变化 → `stop_pie` → 分层汇报。

### Playbook 2：组件偏移 / 材质过曝 / 视觉 Bug（如枪械红外线位置与亮度）
1. **属性定位**：`ue_ed.get_blueprint_component_properties` + `ue_ins.get_blueprint_material_properties`（或 UE 5.9 `ObjectToolset.GetProperties`）读取挂载 Socket、RelativeLocation/Rotation、以及材质实例的 Emissive/Intensity 参数。
2. **建立量化基线**：`start_pie`（或编辑态 `ue_ed.get_objects_verification_screenshot` / UE 5.9 `SceneCaptureToolset`）→ `capture_pie_frame` → `measure_image` 量化高亮区域 RGB/像素范围与准星相对偏移 → `stop_pie`。
3. **修改与前后对比**：备份原 `.uasset` → 用 `ObjectToolset.SetProperties` 调组件位置，用 `MaterialInstanceToolset` / `MaterialToolset` 降自发光强度 → `CompileBlueprint` + `SaveAsset` → 复拍并用 `measure_image` 对比修复前后的数值变化。

### Playbook 3：新建完整玩法子系统（架构设计 + 资产命名 + 蓝图/Input/UMG-MVVM/网络同步）
1. **先设计、定规范（自动协同 UE5 Skills）**：
   - 若已安装 `ue5-architecture`，先按其流程确定 Actor/Component/Subsystem 职责边界、通信方式（Direct / Interface / Delegate）、DataAsset/DataTable 分层与 Content 目录规划；
   - 若已安装 `ue5-epic-cpp-standard`，按其资产命名指南确定新资产前缀，若涉及 C++ 接口则遵循 Epic C++ 规范；
   - 再按需加载 UE 5.9 `BlueprintBasicsSkill`、`MVVMWidgetBindingSkill` 及 Aura `fetch_enhanced_input_skill`。
2. **声明结构先行**：
   - `BlueprintToolset` 建蓝图/变量/函数图/接口，用 `SetVariableReplication(REP_NOTIFY)` 配状态同步并自动生成 `OnRep_`，用 `SetEventReplication` 配 Server/Multicast RPC；
   - `ue_ed.create_input_actions` + `add_input_action_to_mapping_context` 配输入与 IMC 绑定；
   - `WidgetBlueprintEditorSubsystem` + `MVVMToolset` 建界面与 ViewModel 绑定。
3. **DSL 填逻辑 + 统一编译 + 双态验收**：
   - `BlueprintDslToolset.Write` 按单入口写入逻辑（用 `; 中文标题` 建注释框）→ 统一 `CompileBlueprint` + `SaveAsset`；
   - 先用 `render_widget` 无 PIE 看布局，再跑本地 PIE（`run_verification_sequence` + `ui_snapshot`）完成端到端验收。

### Playbook 4：专项系统开发（Niagara / MetaSounds / PCG / StateTree）
1. **先读 UE 5.9 内置官方 Skill**：调 `ToolsetRegistry.AgentSkillToolset.GetSkills({skillPaths: [...]})` 加载对应领域的最新 5.9 规范（例如 `NiagaraFundamentalsSkill`、`MetaSoundFundamentalsSkill`、`Skill_PCGGraphGeneration`）。
2. **原生 Toolset 闭环施工**：
   - Niagara：`NiagaraToolset_System` 查拓扑/改模块，复杂改动前可用 Aura `lock_vfx_plan` / `lock_edit_plan` 校验；
   - MetaSounds：`MetaSoundDiscoveryToolset` → `MetaSoundInspectionToolset` → `MetaSoundAuthoringToolset` 列表批量构图；
   - PCG：`PCGToolset` / `PCGEditorSubsystem` 搭图并用 `GetNodeDataView` 查点云数据；一次性空间批处理直接用 `RunPCGInstantGraph`；
   - StateTree：`StateTreeToolset` 编辑状态、任务、条件与过渡后 `compile`。
3. **视觉/数据验收**：用 UE 5.9 `SceneCaptureToolset` / `Engine.LogSubsystem` 验证结果。

### Playbook 5：C++ 源码改造与性能排障
1. **代码修改与编译分层**：
   - 若已安装 `ue5-architecture`（涉及架构重构/BP 迁 C++）与 `ue5-epic-cpp-standard`（编写/修改/Review UE C++），按优先级协同遵守规范；新增 C++ 模块前必须先说明理由与成本并获用户确认；
   - 编译/日志排错先读 `/Skills/Engine/unreal-log-triage` 或 `/Skills/Engine/unreal-build-diagnosis`；
   - 用 Antigravity 原生文件工具改 `.h`/`.cpp`（改前先备份）；
   - 仅改 `.cpp` 实现体 → `LiveCodingToolset`（秒级热重载）；
   - 改了 `UCLASS`/`UPROPERTY`/`UFUNCTION` 反射宏、类内存布局或 `.Build.cs` → 用 Aura `ue_ed.rebuild_and_restart_editor` 完整重编重启。
2. **性能定位双保险**：
   - 实时开销归因：UE 5.9 `StatsToolset`（Game/Render/RHI/GPU 线程耗时）+ `GpuProfilerToolset`（逐 Pass GPU 开销树）+ `MemoryToolset`；
   - 偶发掉帧/尖刺定位：Aura `start_profiler_capture` → 复现卡顿 → `stop_profiler_capture` → `analyze_profiler_capture` → UE 5.9 `CsvProfilerToolset` 精准定位尖刺帧。

---

## 5. 常见故障自愈速查表

| 症状 | 优先检查与自愈动作 |
| :--- | :--- |
| `unreal_mcp` 报错 `ECONNREFUSED 127.0.0.1:8000` | 确认 UE 5.9 编辑器已启动且启用了 `ModelContextProtocol` + `AllToolsets` 插件；临时可先用 Aura `get_editor_status` 检查编辑器状态 |
| Aura 工具报错或操作落到错误工程 | 调 `get_editor_status` 与 `AssetToolset.GetAssetContentRoots` 核对当前活动工程；确认本机未同时开启多个 UE 编辑器实例 |
| 编辑工具被拒（提示 PIE 中或只读） | 调 `is_pie_active` 检查是否忘记退出 PIE，先 `stop_pie` 再执行资产/关卡写入 |
| `BlueprintDslToolset.Edit` 报 stale Revision 或 `[unknown-pin]` | 重新 `Read` 拿最新 `Revision`；用 `FindNodeReferences` + `Schema` 校验精准调用头与引脚名，切勿把面板显示名写进 DSL |
| 蓝图已改但 PIE 行为毫无变化 | 依次排查：① 是否执行了 `CompileBlueprint` + `SaveAsset`；② 关卡里摆放的 Actor 实例是否覆盖了 CDO 默认值（查 `ObjectToolset.GetProperties` / `ResetProperties`）；③ 子类蓝图是否覆写了同名事件或属性 |
| `simulate_key_press` 没反应 | 先用 UE 5.9 `SlateDebugger.SlateDebuggerSubsystem` / `CommonUIToolset` 查是否被 UI 劫持焦点，再用 Aura `inject_input_action` 绕过按键映射做二分定因 |

---

## 6. 问题上报与 Skill / 工具持续迭代闭环

每次完成 UE 任务后，先做一次 10 秒快速复盘：若遇到真实阻塞、工具异常、文档偏差或值得固化的新经验，**按下方模板在回复末尾单列 `## 工具与流程改进建议`**；本次顺畅无问题则不输出该小节。

### 六类高价值观察维度与改进落点映射

| 观察维度 | 典型信号 | 建议改进落点 |
| :--- | :--- | :--- |
| **1. 工具稳定性与功能缺陷** | 超时、返回空结果、工具报错但实际改了资产、或某刚需能力两套 MCP 都缺 | 提给工具/插件侧修复，或先在 `mcp-best-practices.md` 记入兜底路径 |
| **2. Schema / 路径 / 参数偏差** | 实际必填参数或返回值与手册/工具描述不一致（如参数名大小写、软路径 vs 包路径要求） | 更新 `ue59-mcp-toolsets.md` 或 `aura-mcp-tools.md` 的精确参数提示 |
| **3. 双 MCP 选型与跨通道坑** | 原首选工具不顺手、另一套明显更稳，或两套交叉操作出现脏缓存/锁死 | 修订 `mcp-best-practices.md` 第 1 节决策矩阵或第 2 节跨通道铁律 |
| **4. 流程绕路与 Token 浪费** | 某高频任务重复试错多轮、单次读出数据过大、或可用 `PythonScriptingTools` / `run_verification_sequence` 合并 | 沉淀为 `mcp-best-practices.md` 第 4 节的新 Playbook 或优化 `SKILL.md` 步骤 |
| **5. UE 5.9 / Graph DSL 新坑点** | DSL 某节点语法报错、5.9 新增限制、或引擎内置 `AgentSkillToolset` 新出了更好用的官方技能 | 补充到 `SKILL.md` 第 3 节守则或 `ue59-mcp-toolsets.md` |
| **6. 零额度 / 权限边界异常** | 发现某未隐藏工具触发云端调用/扣费警告，或新版本 Aura 新增了需屏蔽的 `*_agent` | 更新 `mcp_config.json` 的 `AURA_MCP_HIDDEN_TOOLS` 与 `rules/AGENTS.md` |

### 标准上报模板（精简、可直接驱动迭代）

```markdown
## 工具与流程改进建议

1. **[类型：工具缺陷 / Schema偏差 / 流程绕路 / Skill缺口 / 新坑点 / 额度边界] 一句话标题**
   - **涉及对象**：`<MCP服务名 / 工具名>` 或 `<Skill/参考手册路径#小节>`
   - **实测现象**：<简述触发条件、实际报错或绕路过程；未验证的推测明确标注>
   - **改进建议**：<具体改哪份文件怎么改，或工具端建议补什么能力>（如需直接落地请告诉我）
```

> **执行边界**：发现问题时先如实上报并给出具体改法，**不未经用户确认擅自改写 `antigravity-aura` 插件或工具源码**；用户确认后再按备份约定落地修改。若用户希望将多轮问题沉淀为持久化日志，或需面向 Aura 开发者提交英文 Issue 报告，再按 `aura-app-workflow` 约定归档。
