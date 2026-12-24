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
  - **跨类节点改绑限制（实测）**：`RetargetNodeClass` **不支持 `K2Node_VariableGet`**（调用会报 `node type is unsupported or does not reference old_class`）；需要将旧蓝图成员读取节点（如 `BP_Old.*`）改绑为新父类原生属性（如 `NewBase.*`）时，直接用 `GetNodeInfos` 记录连线后执行 `CreateNode("NewBase.<Prop>")` → `ConnectPins` → `DeleteNode` 原地替换。
  - **网络同步（Networking）**：`SetVariableReplication`（`REP_NOTIFY` 自动建 `OnRep_`）、`GetVariableReplication`、`SetEventReplication`、`GetEventReplication`、`GetClassSettings`、`SetClassSettings`
  - 可视化差异导出：`editor_toolset.toolsets.blueprint_diff.BlueprintDiffTools`（`diff_blueprint_html` 工作区对比仓库修订、`diff_blueprint_revisions_html` 双修订对比、`diff_changelist_blueprints_html` 按 changelist 批量输出编辑器风格 HTML Diff）

### Graph DSL 关键写法与审查要点
- 以**代码化方式理解、审查与 Diff 图形化资产**：改前先 `Read` 审阅逻辑链路，改后配合 `BlueprintDslToolset.Diff` 或 `BlueprintDiffTools` 核对差异，避免盲改破坏既有连线。
- 图自有名称一律反引号包裹（`` `self.Health` ``、`` `KismetSystemLibrary.PrintString` ``）；语法关键字与本地 `bind` 变量保持裸写。
- 注释直接持久化到蓝图：独立行 `; 标题`（可带 `[r g b]` 颜色标签）生成注释框，`;;` 嵌套子框；语句行尾 `; 说明` 生成节点气泡注释。
- 构造函数入口写法：`(fn `UserConstructionScript` ...)`；增强输入事件：`` `EnhancedInput|/Game/Input/IA_Move` ``；接口消息调用：`(message `Interface.Func` target ...)`。
- **含 `Debug Key` 或 Enhanced Input `Get IA_*` 节点时的只读兜底**：对含这类节点的蓝图无作用域全量调用 `BlueprintDslToolset.Read` 可能触发 `Unresolved node types`（`[unresolved-node-type]`）报错拒读；此时改为传入目标函数/子图 `scope` 局部读取，或退回 `BlueprintToolset`（`ListGraphs`/`FindNodes`/`GetNodeInfos`）、Aura `get_asset_graph` 或 `PythonScriptingTools` 只读检查；跨资产排查引用时切勿把 `Read` 异常视作“未命中”。
- **孤立死节点与 `Edit` 全图重建提醒**：`Read` 仅输出入口可达子图，不会暴露断开的孤立死节点（但孤立节点仍会保留 `AssetRegistry` 硬引用），彻底清理蓝图时需配合 `BlueprintToolset.FindNodes` 清理 `EventGraph`；此外，若 `Edit` 返回 `full-rebuild path` 警告且图内含 `goto` / 跨入口共享节点，应警惕非合流分支被错误合流，改用 `BlueprintToolset` 节点级原地替换（详见 [协同最佳实践指南](./mcp-best-practices.md) 第 2 节第 5 条）。

---

## 2. Asset to JSON & 项目结构勘察速查

| 目的 | 推荐 Toolset | 核心工具 |
| :--- | :--- | :--- |
| 项目资产地图与依赖拓扑 | `EditorToolset.AssetToolset` | `FindAssets`、`GetDependencies`、`GetReferencers`、`GetAssetClass`、`GetAssetTags`、`GetMetadataTags`、`ValidateAssets`、`SaveAsset`、`Delete`、`FixUpRedirectors`（注：5.9 `AssetToolset` 不含 `RenameAsset`，无损改名可在单段 `PythonScriptingTools.execute_python` 内执行 `unreal.EditorAssetLibrary.rename_asset(old, new)` 后串行 `await call_tool("EditorToolset.AssetToolset.FixUpRedirectors", path=old, bDeleteRedirectors=True)`；**删除零引用资产须优先用 `AssetToolset.GetReferencers` + `AssetToolset.Delete`，避开 `EditorAssetLibrary.delete_asset` 假阳性不删盘坑点**） |
| **UAsset / CDO / 组件 → 结构化 JSON & Schema** | `EditorToolset.ObjectToolset` | `ListProperties`（轻量路径+容器数量）→ `GetPropertySchema`（JSON Schema）→ `GetProperties` / `SetProperties` / `ResetProperties`、`SearchSubclasses` |
| UMG 结构与绑定静态分析 | `WidgetStaticAnalysisToolset.WidgetStaticAnalysisToolset` | `DescribeWidget`、`GetWidgetTreeDepth`、`GetWidgetConnectionMap`、`GetViewModelConnectionMap`、`TraceWidgetPropertyOverrides` |
| 数据资产 / 表 / 结构体 / 枚举 | `EditorToolset.DataAssetToolset`、`DataTableToolset`、`CurveTableToolset`、`StringTableToolset`、`UserDefinedStructToolset`、`UserDefinedEnumToolset` | 读写、导入导出、`DataAssetToolset` 支持 Diff；**桥接 C++ `uint8` / `UENUM` 与蓝图 `UserDefinedEnum` 前，务必先用 `UserDefinedEnumToolset.GetEnumerators(enum=...)` 核对真实 `index / value / displayName` 映射**（历史上增删过条目的 `UserDefinedEnum` 其 `NewEnumeratorN` 内部名后缀常与底层 `uint8` 索引倒挂，切勿按编号后缀臆断） |
| 编辑器内 Python 自动化底座 | `editor_toolset.toolsets.python_scripting.PythonScriptingTools` | `read_me`（首次必读）→ `search_symbols` / `get_symbol`（查实时 `unreal` API 与已注册 Toolset）→ `execute_python`（脚本内直接调 `call_tool` 串联多资产操作并过滤聚合后再返回） |

---

## 2.5 Python 自动化底座、`FabToolset` 与 Insights / 性能分析速查

### Python 自动化底座（`PythonScriptingTools`）
- **UE 5.9 Python API 扩展覆盖**：音频、MetaSounds、建模、物理、Niagara、材质、PCG、网络、UI、Sequencer、动画等全领域。
- **标准用法**：每会话首次执行前先调 `read_me`；调用不熟悉的 `unreal` API 前用 `search_symbols` + `get_symbol` 核实当前编辑器会话真实签名，绝不凭旧版记忆硬写；在 `execute_python` 中可直接调用 `unreal.*` 与引擎内已注册 Toolset 批量串联多资产操作。
- **入参格式与输出回收约定（实测坑点）**：
  - `execute_python` 的 `script` 参数必须为 `CodeBlock` 对象：`{"script": {"content": "<python代码>", "language": "Python"}}`（直接传纯字符串会报参数类型错误）；
  - 脚本**末尾一行若为表达式**（如 `dict`、`list`、`str`），其求值结果会直接序列化回传至 `returnValue`（无需绕道日志）；仅当脚本以语句结束或返回 `None` 时 `returnValue` 才为空字符串；`print()` 写入 `LogPython` 而不进入 `returnValue`，必要时可在脚本内使用 `assert` 或 `unreal.log("<TAG> ...")` 配合 `Engine.LogSubsystem` / `ue_ins.get_unreal_output_logs` 排查；
  - 批量盘点蓝图父类时，`Blueprint` 对象不暴露 `parent_class` 属性且 `BlueprintGeneratedClass` 无 `get_super_class()`，应直接读取 `AssetData.get_tag_value("ParentClass")`（无需加载资产即可获取父类路径）；
  - **UE 5.9 `EditorAssetLibrary.delete_asset()` 假阳性不删盘坑点（实测）**：在 UE 5.9 编辑器 Python 中批量调用 `unreal.EditorAssetLibrary.delete_asset(pkg)` 删除 `UserDefinedStruct` / `UserDefinedEnum` / `Blueprint` 等零引用资产时，接口虽返回 `True` 并打印 `Force Deleting 1 Package(s)` 与 `LogObjectTools: Warning: Detected inconsistencies between reference gathering algorithms`，但绝大多数 `.uasset` 实际仍残留在磁盘与 AssetRegistry 中且级联引用不刷新；批量清理零引用资产应改用 UE 5.9 原生 `await call_tool("EditorToolset.AssetToolset.GetReferencers", assetPath=pkg)` + `await call_tool("EditorToolset.AssetToolset.Delete", path=pkg)`（依赖项按拓扑先后串行删除），删后同时校验 `does_asset_exist == False` 与磁盘文件已移除；
  - **构造 `unreal.Rotator` 与持久化修改 `StaticMeshSocket`（实测坑点）**：`unreal.Rotator(...)` 的位置参数顺序为 `(roll, pitch, yaw)` 而非 C++ 的 `(Pitch, Yaw, Roll)`，构造旋转量一律使用关键字参数 `unreal.Rotator(roll=..., pitch=..., yaw=...)`；修改 `StaticMeshSocket` 切勿直接给 `sock.relative_rotation` 赋值（仅改内存副本且不标脏，重启回退），必须依次调用 `mesh.modify()` + `sock.modify()` + `sock.set_editor_property(...)` + `unreal.EditorAssetLibrary.save_loaded_asset(mesh, only_if_is_dirty=False)` 并回读确认；
  - **PIE 态运行期两大坑点（实测）**：
    1. 在 `execute_python` 内使用 `await asyncio.sleep(...)` 不会推进 PIE 的 `UActorComponent::TickComponent()`；验收 Tick 驱动的曲线、弹簧或短脉冲（如 0.2s 跳跃/后坐力）应改用 `ue_ed.run_verification_sequence` + `start_state_recording` / `wait_pie_seconds` 在引擎侧单次原子采样，避免跨轮次 LLM 思考间隙吃掉短时间轴；
    2. 严禁对运行中 PIE 的 Actor/Component 调用 `set_editor_property(...)`——UE Python 的 `set_editor_property` 会触发 `PostEditChangeProperty` → `AActor::RerunConstructionScripts()`，导致蓝图实例变量、`Transient` C++ 指针和 `AnimInstance` 在下一帧被静默重置；PIE 驱动状态应通过真实输入（`simulate_key_press` / `inject_input_action`）或 `UFUNCTION` 方法。
- **典型工程场景**：
  - **批量资产与场景处理**：资产命名规范校验、材质批量替换、LOD 检查、关卡批量清理、元数据/标签规范化；
  - **跨工具链协同**：结合 `/Skills/Engine/unreal-headless-run` 对接 CI/CD、构建系统与外部需求/文档自动化流程；
  - **工程流程标准化**：将确定性高、重复执行的流程沉淀为项目内可版本管理的可复用脚本。

### Fab 资源检索与安装（`FabToolset.FabToolset`）
- **6 个精确工具**：
  - `SearchFabListings` / `SearchFabSellers`：免登录检索 Fab 市场与卖家（先搜卖家拿 `sellerId`，再做筛选）。
  - `SearchFabMyLibrary` / `GetFabListingDetails`：查询用户已购资源库与详情（描述、标签、价格、许可、支持版本）。
  - `InstallFabListing`：将用户已购或免费资产直接导入运行中的编辑器（支持 `unreal-engine`、`glb`、`gltf`、`fbx`、`converted-files`、`metahuman`）。
  - `FabSignIn`：未登录时打开系统浏览器完成一次性 Epic/Fab 账号登录。
- **关键红线**：
  - 每次提及 Fab 资产必须**原样复制**工具返回的完整 `fabUrl`，严禁自行拼接或缩短 `listingId`；
  - 仅在用户明确要求安装时调用 `InstallFabListing`；该工具为异步 fire-and-forget（返回 `handed-to-editor` 表示开始下载，切勿误报“已导入就绪”；代码插件安装后需重启编辑器）；
  - `limitedTimeFree` 限时免费资产需用户先在 `fabUrl` 加入个人库，再从 `SearchFabMyLibrary` 安装。

### 性能分析与 Insights MCP（`PerfToolset` + `UnrealInsightsMCP.exe`）
- **编辑器内置实时与 CSV 性能工具**：
  - `PerfToolset.StatsToolset`：`GetFrameTimings`、`GetFrameTree`、`ListStatGroups`、`GetStatCounters`
  - `PerfToolset.GpuProfilerToolset`：`TriggerGPUProfile`（抓取下一渲染帧的嵌套 GPU Pass 树，定位瓶颈 Pass/材质）
  - `PerfToolset.MemoryToolset`：`GetProcessMemory`
  - `PerfToolset.CsvProfilerToolset`：`GetCsvInfo`、`TopStats`、`ReduceStat`（均值/最小/最大/P50/P90/P95/P99）、`ReadStatValues`、`ListEvents`（大体积 `.csv`/`.csv.bin` 在服务端聚合，不爆上下文）
  - `RewindDebuggerToolset` / `RewindDebuggerVLogToolset`：Trace 回放、事件时间轴与 Visual Logger 排查
- **Unreal Insights MCP（`antigravity-aura_insights_mcp`，`UE_5.9\Engine\Binaries\Win64\UnrealInsightsMCP.exe -mcp-proxy`）**：
  - **4 个顶层元工具**（纯本地 0 额度，最长 16 字符无需短别名代理）：`trace_open`、`list_toolsets`、`describe_toolset`（注意与 `unreal_mcp` 的复数 `describe_toolsets` 区分！）、`call_tool`。
  - **必须使用 `-mcp-proxy` 守护进程模式**：仅该模式支持 `trace-live` 实时控制运行中的 UE 进程，且已加载的 `.utrace` 会话在 MCP 重连后保留（可通过 `UNREAL_INSIGHTS_MCP_IDLE_SHUTDOWN_S=300` 控制空闲回收时间）。
  - **11 个实测内置工具集**：
    - `trace-live`（守护进程专属）：`trace_targets`（MessageBus 发现运行中的 UE 编辑器或 `-messaging` 客户端）、`trace_target_status`、`trace_start`、`trace_stop`（可停止并直接加载）、`trace_channels`、`trace_pause`、`trace_resume`、`trace_bookmark`、`trace_screenshot`
    - `trace-session`：`server_info`、`trace_sessions`、`trace_close`（释放已加载 trace 内存）
    - `trace-cpu`：CPU Timing、帧列表、卡顿（hitches）、计数器与会话元数据
    - `trace-gpu`：GPU 队列、GPU 帧耗时、Busy/Wait/Idle 与超预算帧（从 `trace_gpu_overview` 起手；需 `trace_open include_gpu=true`）
    - `trace-memory`：内存总览、时间轴、LLM Tag 分配增长、按内容包/插件路径归因（需 `trace_open include_memory=true`）
    - `trace-objects`：UObject 快照（类计数与内存占比；需 `trace_open include_objects=true`）
    - `trace-assets`：异步资产加载请求耗时分析（需 `trace_open include_asset_loading=true`）
    - `trace-net`：NetProfiler 线缆字节、网络卡顿与超大对象分析（需 `trace_open include_net=true`）
    - `trace-logs`：Trace 录制期日志汇总与过滤检索
    - `trace-verse` / `trace-export`：VerseVM 采样与原始 Trace 事件流式导出

> **慢任务写操作需串行**：`EditorToolset.AssetToolset.SaveAsset` 等会触发编辑器 Slow Task 的写工具**不可并发同时调用多个**，否则后发调用会被拒并返回 `Not run: the Unreal Editor is running a slow task`。批量保存或多个重型写操作应串行执行，或放入单段 `PythonScriptingTools.execute_python` 内按顺序 `await call_tool(...)`。
>
> **已知限制：`AnimSequence.Notifies` 无法经 `ObjectToolset` 或受保护属性直读（推荐改用 `AnimationLibrary`）**：
> - 对 `AnimSequence` / `AnimSequenceBase` 调用 `EditorToolset.ObjectToolset.GetProperties(properties=["Notifies"])` 会报错 `the following properties could not be read: - 'Notifies'`；在编辑器 Python 中直接调用 `anim.get_editor_property('notifies')` 也会因属性受保护而抛异常。
> - **推荐替代途径（已实测）**：在 `PythonScriptingTools.execute_python` 中通过引擎动画库 `unreal.AnimationLibrary` 只读查询 Notify 列表与时间轴，再访问内嵌子对象实例属性：
>   - 枚举与时间：`unreal.AnimationLibrary.get_animation_notify_events(anim)`、`get_animation_notify_track_names(anim)`、`get_animation_notify_event_names(anim)`、`get_animation_notify_events_for_track(anim, track_name)`、`get_anim_notify_event_trigger_time(ev)`、`get_anim_notify_event_duration(ev)`；
>   - 读取内嵌实例字段：对返回的每个 `AnimNotifyEvent` 调用 `ev.get_editor_property('notify')`（`UAnimNotify`）或 `ev.get_editor_property('notify_state_class')`（`UAnimNotifyState`），拿到内嵌子对象后再读取具体 `UPROPERTY`（如 `ns.get_editor_property('casing_drop_sound')`）或将子对象路径交给 `ObjectToolset.GetProperties` 检查（注意：动画序列内嵌 Notify 实例可能早于新加 CDO 默认值被序列化，必要时用该链路核查实例字段是否仍为 `None`）。

---

## 3. UE 5.9 扩展领域 Toolsets 全景表

| 领域 | 精确 Toolset 名称 | 典型用法 |
| :--- | :--- | :--- |
| **MetaSounds 音频** | `MetaSoundToolset.MetaSoundDiscoveryToolset`<br>`MetaSoundToolset.MetaSoundInspectionToolset`<br>`MetaSoundToolset.MetaSoundAuthoringToolset` | 先查节点类/接口/Page → 读图 → 批量列表构建与连接（一次调用建整图） |
| **Niagara 粒子 VFX** | `NiagaraToolsets.NiagaraToolset_System`（46）<br>`NiagaraToolsets.NiagaraToolset_Component`<br>`NiagaraToolsets.NiagaraToolset_Blueprint`<br>`NiagaraToolsets.NiagaraToolset_Assets`<br>`NiagaraToolsets.NiagaraToolset_Info` | 系统/发射器/模块/拓扑/动态输入链/依赖/编译状态全量编辑与组件运行时覆盖 |
| **PCG 程序化生成** | `PCGToolset.PCGToolset`（32）<br>`PCGToolset.PCGSpatialToolset`<br>`PCGEditor.PCGEditorSubsystem`（42） | 构建与执行 PCG 图、检查 `GetNodeDataView`、`RunPCGInstantGraph` 即时空间批处理 |
| **Networking / 回放排查** | `BlueprintToolsets.BlueprintToolset`（复制/RPC）<br>`EditorToolset.ObjectToolset`（复制属性）<br>`RewindDebuggerToolset.RewindDebuggerToolset`<br>`RewindDebuggerVLogToolset.RewindDebuggerVLogToolset` | 配 `REP_NOTIFY` / RPC、查状态同步与时间轴事件/Visual Logger 回放 |
| **AI & Gameplay** | `state_tree_toolset.state_tree.StateTreeToolset`（49）<br>`AIModuleToolset.BehaviorTreeToolset`<br>`AIModuleToolset.EnvironmentQueryToolset`<br>`GASToolsets.GameplayAbilityToolset` / `GameplayCueToolset` / `AttributeSetToolset` / `AbilitySystemInspectorToolset`<br>`GameplayTagsToolset.GameplayTagsToolset`<br>`NavMeshToolset.NavMeshToolset`<br>`WorldConditionsToolset.WorldConditionTools`<br>`GameFeaturesToolset.GameFeaturesToolset` | StateTree/BT/EQS 全编辑、GAS 资产与运行时 ASC 检查、NavMesh 可达性查询、GameFeatures 生命周期 |
| **UMG / MVVM / CommonUI / Slate** | `UMGEditor.WidgetBlueprintEditorSubsystem`<br>`UMGEditor.UMGDebuggerSubsystem`<br>`MVVMToolset.MVVMToolset`（36）<br>`CommonUIToolset.CommonUIToolset`<br>`WidgetFinder.WidgetFinderSubsystem`<br>`WidgetExecutor.WidgetExecutorSubsystem`<br>`SlateInspectorToolset.SlateInspectorToolset`<br>`SlateDebugger.SlateDebuggerSubsystem` | 控件树编辑、MVVM ViewModel 与绑定、CommonUI 焦点/路由调试、Widget 生命周期日志；PIE 活体 UI 操控推荐 `WidgetFinder`（`StartService`/`Query`/`StopService`）→ `WidgetExecutor`（`ActivateWindow`/`Click`/`SelectOption`） |
| **材质 / 网格 / 纹理 / 物理 / 变形** | `EditorToolset.MaterialToolset` / `MaterialInstanceToolset`<br>`EditorToolset.StaticMeshToolset` / `SkeletalMeshToolset`<br>`SkeletalMeshEditor.SkeletalMeshEditorSubsystem`<br>`EditorToolset.TextureToolset` / `CurveAtlasToolset`<br>`TextureGraphToolset.TextureGraphTools`<br>`PhysicsToolsets.PhysicsAssetToolset`<br>`ChaosClothAssetToolset.ChaosClothAssetToolset`<br>`DataflowEditor.DataflowScriptingSubsystem`<br>`CustomizableObjectEditor.CustomizableObjectScriptingSubsystem`<br>`OptimusScripting.DeformerGraphScriptingSubsystem` | 材质表达式图与 Diff、静态/骨骼网格 LOD/插槽/碰撞/Nanite、程序化 TextureGraph、物理资产、布料 Dataflow、Mutable CO、Deformer Graph |
| **动画 / ControlRig / Sequencer** | `AnimBlueprintToolset.AnimBlueprintDslToolset`<br>`animation_toolset.toolsets.controlrig.ControlRigTools`<br>`IKRigEditor.IKRigToolset` / `IKRigSolverToolset` / `IKRetargeterToolset` / `IKRetargetOpToolset` / `IKRetargetEvaluationToolset`<br>`LevelSequenceEditor.LevelSequenceEditorSubsystem`<br>`AnimationAssistantToolset.SequencerDirectorToolset`<br>`SequencerScripting.*` / `SequenceValidator.SequenceValidatorSubsystem` | AnimBP DSL、Control Rig 图编辑、IK Rig 与批量重定向、Sequencer 轨道/事件/校验 |
| **关卡 / 视口 / 输入 / 录制 / 性能 / 编译** | `EditorToolset.LevelToolset` / `ActorToolset` / `EditorAppToolset`<br>`Engine.WorldPartitionBlueprintLibrary`<br>`InputToolset.InputToolset`<br>`SceneCaptureToolset.SceneCaptureToolset`<br>`PerfToolset.StatsToolset` / `GpuProfilerToolset` / `CsvProfilerToolset` / `MemoryToolset`<br>`LiveCodingToolset.LiveCodingToolset`（注：当前 5.9 `call_tool` 路由可能报 `Tool not found`，编译优先改用 `ue_ed.trigger_live_coding` / `rebuild_and_restart_editor`）<br>`AutomationTestToolset.AutomationTestToolset`<br>`Engine.ConsoleSubsystem` / `Engine.LogSubsystem`<br>`ConfigSettingsToolset.ConfigSettingsToolset`<br>`SourceControl.SourceControlHelpers` / `FabToolset.FabToolset` | 关卡/WP/Actor 编辑、PIE 控制与按键注入、视口截图/MP4 录制/诊断视图、CPU/GPU/CSV 性能分析、Live Coding、自动化测试、CVar 与日志 |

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
