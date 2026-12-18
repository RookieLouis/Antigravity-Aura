# UE 5.9 `unreal_mcp` 工具集与官方 Skill 速查手册

> 全部通过 `antigravity-aura_unreal_mcp`（`http://127.0.0.1:8000/mcp`）本地调用，**0 Aura 额度消耗**。
> 调用任何子工具前务必执行：`describe_toolsets`（查工具名）→ `describe_tools`（查精确入参 schema）→ `call_tool`。

---

## 1. Graph DSL 速查（整体读取、局部精准替换、事务性编译）

### 核心 Toolsets
- **蓝图 & 关卡蓝图**：`BlueprintToolsets.BlueprintDslToolset`
  - `Docs`：返回通用 S-expression 语法 + Blueprint 方言手册（**首次编辑前必读**）
  - `Read`：按 `Scope` 读为规范 DSL 并返回 `Revision`
    - `Scope = ""`（整资产） / `"EventGraph"`（单图） / `"EventGraph/ReceiveBeginPlay"`（单入口，含空格或 `/` 的段用反引号包裹，如 `` `My Graph` ``）
    - 关卡蓝图资产路径格式：`<MapPath>.<MapName>:PersistentLevel.<MapName>`（例如 `/Game/Maps/Arena.Arena:PersistentLevel.Arena`）
  - `FindNodeReferences`：按面板名/分类查规范调用头（如 `Owner.Member`、`self.Member`、`|MakeArray`），**切勿用面板显示名充当调用头**
  - `Schema`：查陌生节点的输入/输出引脚与可写参数
  - `Edit`：传最新 `Revision` 做有序精确字符串替换（保留未改动节点与布局；任何解析/校验错误自动整批回滚）
  - `Write`：整入口或大结构事务性写入（**务必限定到目标入口 `Scope`**；upsert 语义，删除顶层入口或锚定节点使用 `:!delete`，如 `(event `Foo` :!delete)`、`(\`Timeline|Fade\` :!delete)`）
  - `Diff`：对比两个蓝图的 DSL、折叠节点、宏图与类默认值
- **动画蓝图**：`AnimBlueprintToolset.AnimBlueprintDslToolset`
  - `Docs` / `Read` / `Schema` / `Edit` / `Write`：覆盖 AnimGraph、状态机与过渡规则
- **配套蓝图结构工具**：`BlueprintToolsets.BlueprintToolset`
  - 声明与管理：`AddVariable`、`AddStructVariable`、`AddObjectVariable`、`AddFunctionGraph`、`AddEvent`、`AddEventDispatcher`、`AddTimeline`、`AddInterface`、`SetParent`、`ApplyInstanceChanges`、`ArrangeGraphLayered`、`CompileBlueprint`
  - **网络同步（Networking）**：`SetVariableReplication`（`REP_NOTIFY` 自动建 `OnRep_`）、`GetVariableReplication`、`SetEventReplication`、`GetEventReplication`、`GetClassSettings`、`SetClassSettings`
  - 可视化差异导出：`editor_toolset.toolsets.blueprint_diff.BlueprintDiffTools`

### Graph DSL 关键写法要点
- 图自有名称一律反引号包裹（`` `self.Health` ``、`` `KismetSystemLibrary.PrintString` ``）；语法关键字与本地 `bind` 变量保持裸写。
- 注释直接持久化到蓝图：独立行 `; 标题`（可带 `[r g b]` 颜色标签）生成注释框，`;;` 嵌套子框；语句行尾 `; 说明` 生成节点气泡注释。
- 构造函数入口写法：`(fn `UserConstructionScript` ...)`；增强输入事件：`` `EnhancedInput|/Game/Input/IA_Move` ``；接口消息调用：`(message `Interface.Func` target ...)`。

---

## 2. Asset to JSON & 项目结构勘察速查

| 目的 | 推荐 Toolset | 核心工具 |
| :--- | :--- | :--- |
| 项目资产地图与依赖拓扑 | `EditorToolset.AssetToolset` | `FindAssets`、`GetDependencies`、`GetReferencers`、`GetAssetClass`、`GetAssetTags`、`GetMetadataTags`、`ValidateAssets`、`SaveAsset`、`FixUpRedirectors` |
| **UAsset / CDO / 组件 → 结构化 JSON & Schema** | `EditorToolset.ObjectToolset` | `ListProperties`（轻量路径+容器数量）→ `GetPropertySchema`（JSON Schema）→ `GetProperties` / `SetProperties` / `ResetProperties`、`SearchSubclasses` |
| UMG 结构与绑定静态分析 | `WidgetStaticAnalysisToolset.WidgetStaticAnalysisToolset` | `DescribeWidget`、`GetWidgetTreeDepth`、`GetWidgetConnectionMap`、`GetViewModelConnectionMap`、`TraceWidgetPropertyOverrides` |
| 数据资产 / 表 / 结构体 / 枚举 | `EditorToolset.DataAssetToolset`、`DataTableToolset`、`CurveTableToolset`、`StringTableToolset`、`UserDefinedStructToolset`、`UserDefinedEnumToolset` | 读写、导入导出、`DataAssetToolset` 支持 Diff |
| 编辑器内批量聚合脚本 | `editor_toolset.toolsets.python_scripting.PythonScriptingTools` | 单段 Python 内调 `call_tool` 串联多资产操作并过滤聚合后再返回，大幅降低 token 与往返次数 |

---

## 3. UE 5.9 扩展领域 Toolsets 全景表

| 领域 | 精确 Toolset 名称 | 典型用法 |
| :--- | :--- | :--- |
| **MetaSounds 音频** | `MetaSoundToolset.MetaSoundDiscoveryToolset`<br>`MetaSoundToolset.MetaSoundInspectionToolset`<br>`MetaSoundToolset.MetaSoundAuthoringToolset` | 先查节点类/接口/Page → 读图 → 批量列表构建与连接（一次调用建整图） |
| **Niagara 粒子 VFX** | `NiagaraToolsets.NiagaraToolset_System`（46）<br>`NiagaraToolsets.NiagaraToolset_Component`<br>`NiagaraToolsets.NiagaraToolset_Blueprint`<br>`NiagaraToolsets.NiagaraToolset_Assets`<br>`NiagaraToolsets.NiagaraToolset_Info` | 系统/发射器/模块/拓扑/动态输入链/依赖/编译状态全量编辑与组件运行时覆盖 |
| **PCG 程序化生成** | `PCGToolset.PCGToolset`（32）<br>`PCGToolset.PCGSpatialToolset`<br>`PCGEditor.PCGEditorSubsystem`（42） | 构建与执行 PCG 图、检查 `GetNodeDataView`、`RunPCGInstantGraph` 即时空间批处理 |
| **Networking / 回放排查** | `BlueprintToolsets.BlueprintToolset`（复制/RPC）<br>`EditorToolset.ObjectToolset`（复制属性）<br>`RewindDebuggerToolset.RewindDebuggerToolset`<br>`RewindDebuggerVLogToolset.RewindDebuggerVLogToolset` | 配 `REP_NOTIFY` / RPC、查状态同步与时间轴事件/Visual Logger 回放 |
| **AI & Gameplay** | `state_tree_toolset.state_tree.StateTreeToolset`（49）<br>`AIModuleToolset.BehaviorTreeToolset`<br>`AIModuleToolset.EnvironmentQueryToolset`<br>`GASToolsets.GameplayAbilityToolset` / `GameplayCueToolset` / `AttributeSetToolset` / `AbilitySystemInspectorToolset`<br>`GameplayTagsToolset.GameplayTagsToolset`<br>`NavMeshToolset.NavMeshToolset`<br>`WorldConditionsToolset.WorldConditionTools`<br>`GameFeaturesToolset.GameFeaturesToolset` | StateTree/BT/EQS 全编辑、GAS 资产与运行时 ASC 检查、NavMesh 可达性查询、GameFeatures 生命周期 |
| **UMG / MVVM / CommonUI / Slate** | `UMGEditor.WidgetBlueprintEditorSubsystem`<br>`UMGEditor.UMGDebuggerSubsystem`<br>`MVVMToolset.MVVMToolset`（36）<br>`CommonUIToolset.CommonUIToolset`<br>`WidgetFinder.WidgetFinderSubsystem`<br>`WidgetExecutor.WidgetExecutorSubsystem`<br>`SlateInspectorToolset.SlateInspectorToolset`<br>`SlateDebugger.SlateDebuggerSubsystem` | 控件树编辑、MVVM ViewModel 与绑定、CommonUI 焦点/路由调试、Widget 生命周期日志、Slate 自动化点击 |
| **材质 / 网格 / 纹理 / 物理 / 变形** | `EditorToolset.MaterialToolset` / `MaterialInstanceToolset`<br>`EditorToolset.StaticMeshToolset` / `SkeletalMeshToolset`<br>`SkeletalMeshEditor.SkeletalMeshEditorSubsystem`<br>`EditorToolset.TextureToolset` / `CurveAtlasToolset`<br>`TextureGraphToolset.TextureGraphTools`<br>`PhysicsToolsets.PhysicsAssetToolset`<br>`ChaosClothAssetToolset.ChaosClothAssetToolset`<br>`DataflowEditor.DataflowScriptingSubsystem`<br>`CustomizableObjectEditor.CustomizableObjectScriptingSubsystem`<br>`OptimusScripting.DeformerGraphScriptingSubsystem` | 材质表达式图与 Diff、静态/骨骼网格 LOD/插槽/碰撞/Nanite、程序化 TextureGraph、物理资产、布料 Dataflow、Mutable CO、Deformer Graph |
| **动画 / ControlRig / Sequencer** | `AnimBlueprintToolset.AnimBlueprintDslToolset`<br>`animation_toolset.toolsets.controlrig.ControlRigTools`<br>`IKRigEditor.IKRigToolset` / `IKRigSolverToolset` / `IKRetargeterToolset` / `IKRetargetOpToolset` / `IKRetargetEvaluationToolset`<br>`LevelSequenceEditor.LevelSequenceEditorSubsystem`<br>`AnimationAssistantToolset.SequencerDirectorToolset`<br>`SequencerScripting.*` / `SequenceValidator.SequenceValidatorSubsystem` | AnimBP DSL、Control Rig 图编辑、IK Rig 与批量重定向、Sequencer 轨道/事件/校验 |
| **关卡 / 视口 / 输入 / 录制 / 性能 / 编译** | `EditorToolset.LevelToolset` / `ActorToolset` / `EditorAppToolset`<br>`Engine.WorldPartitionBlueprintLibrary`<br>`InputToolset.InputToolset`<br>`SceneCaptureToolset.SceneCaptureToolset`<br>`PerfToolset.StatsToolset` / `GpuProfilerToolset` / `CsvProfilerToolset` / `MemoryToolset`<br>`LiveCodingToolset.LiveCodingToolset`<br>`AutomationTestToolset.AutomationTestToolset`<br>`Engine.ConsoleSubsystem` / `Engine.LogSubsystem`<br>`ConfigSettingsToolset.ConfigSettingsToolset`<br>`SourceControl.SourceControlHelpers` / `FabToolset.FabToolset` | 关卡/WP/Actor 编辑、PIE 控制与按键注入、视口截图/MP4 录制/诊断视图、CPU/GPU/CSV 性能分析、Live Coding、自动化测试、CVar 与日志 |

---

## 4. UE 5.9 内置官方 `AgentSkillToolset` 高频路径

按需调用 `call_tool(toolset_name="ToolsetRegistry.AgentSkillToolset", tool_name="GetSkills", arguments={"skillPaths": [...]})` 直接拉取 Epic 官方最新 UE 5.9 专项指南：

- **蓝图 / 材质 / 关卡 / Diff**：
  - `/EditorToolset/Python/editor_toolset/skills/blueprint_basics_PY.BlueprintBasicsSkill`
  - `/EditorToolset/Python/editor_toolset/skills/material_basics_PY.MaterialBasicsSkill`
  - `/EditorToolset/Python/editor_toolset/skills/placing_actors_PY.PlacingActorsSkill`
  - `/EditorToolset/Python/editor_toolset/skills/diffing_PY.DiffingSkill`
- **UMG / MVVM / UI 排错**：
  - `/EditorToolset/Python/editor_toolset/skills/umg_basics_PY.UMGBasicsSkill`
  - `/EditorToolset/Python/editor_toolset/skills/debug_runtime_ui_bug_PY.DebugRuntimeUIBugSkill`
  - `/EditorToolset/Python/editor_toolset/skills/analyze_widget_navigation_PY.AnalyzeWidgetNavigationSkill`
  - `/MVVMToolset/Python/mvvm_toolset/skills/widget_binding_PY.MVVMWidgetBindingSkill`
  - `/WidgetStaticAnalysisToolset/Python/widget_static_analysis_toolset/skills/generate_widget_description_document_PY.GenerateWidgetDescriptionDocumentSkill`
- **MetaSounds（音频）**：
  - `/MetaSoundToolset/Python/metasound_toolset/skills/fundamentals_PY.MetaSoundFundamentalsSkill`
  - `/MetaSoundToolset/Python/metasound_toolset/skills/workflows_PY.MetaSoundWorkflowsSkill`
  - `/MetaSoundToolset/Python/metasound_toolset/skills/trigger_topology_PY.MetaSoundTriggerTopologySkill`
  - `/MetaSoundToolset/Python/metasound_toolset/skills/performance_PY.MetaSoundPerformanceSkill`
- **Niagara（VFX）**：
  - `/NiagaraToolsets/Python/skills/fundamentals_PY.NiagaraFundamentalsSkill`
  - `/NiagaraToolsets/Python/skills/renderers_PY.NiagaraRenderersSkill`
  - `/NiagaraToolsets/Python/skills/blueprint_interop_PY.NiagaraBlueprintInteropSkill`
  - `/NiagaraToolsets/Python/skills/custom_hlsl_PY.NiagaraCustomHLSLSkill`
  - `/NiagaraToolsets/Python/skills/optimization_PY.NiagaraOptimizationSkill`
- **PCG（程序化）**：
  - `/PCGToolset/Skills/Skill_PCGGraphGeneration.Skill_PCGGraphGeneration_C`
  - `/PCGToolset/Skills/Skill_InstantLevelOperations.Skill_InstantLevelOperations_C`
  - `/Skills/PCG`、`/Skills/PCG/debug-inspection`、`/Skills/PCG/performance`
- **Sequencer / 视口诊断 / C++ 编译与日志 / 包体裁剪**：
  - `/AnimationAssistantToolset/Python/animation_toolset/skills/sequencer_core_PY.SequencerCoreSkill`
  - `/Script/SceneCaptureToolset.SceneCaptureDiagnosticsSkill`
  - `/Skills/Engine/unreal-build-diagnosis`
  - `/Skills/Engine/unreal-log-triage`
  - `/Skills/Engine/unreal-headless-run`
  - `/Skills/Engine/unreal-trim`
