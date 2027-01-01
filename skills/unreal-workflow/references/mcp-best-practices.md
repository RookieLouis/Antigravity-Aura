# Aura 本地 MCP 与 UE 5.9 MCP 协同最佳实践指南

> 本手册作为 `unreal-workflow` 的第三份按需参考文档，聚焦 **如何在当前 Antigravity 主模型（如 Neon）主导下，把 UE 5.9 原生 `unreal_mcp`、Aura 本地 `ue_ins` / `ue_ed` MCP（经 `scripts/mcp-schema-proxy.mjs` 全量解锁）以及已安装的 `ue5-architecture` / `ue5-epic-cpp-standard` 规范 Skill 配合到极致**，做到：**选型不纠结、跨通道不撞车、上下文省 token、除 Autopilot 外 0 Aura 额度消耗**。
>
> 具体工具名清单另见：[UE 5.9 MCP 工具集速查手册](./ue5.9-mcp-toolsets.md) 与 [Aura 本地 MCP 工具速查手册](./aura-mcp-tools.md)。

---

## 1. 重叠能力选型决策矩阵（同一件事两套都能做，到底选谁？）

| 任务领域 | 第一顺位（首选） | 互补 / 兜底 | 选型理由 |
| :--- | :--- | :--- | :--- |
| **蓝图逻辑读/改** | UE 5.9 `BlueprintDslToolset`（`Read` / `Edit` / `Write`） | Aura `unreal_editor` 细粒度节点/子图工具 | Graph DSL 整图/单入口事务性编译，一次成型、自动回滚且保留原布局；Aura 补足 `tidy_blueprint_graph` / `collapse_graph` 等快捷整理 |
| **动画蓝图（AnimBP）** | UE 5.9 `AnimBlueprintDslToolset` | Aura `get_asset_meta` | 原生支持 AnimGraph、状态机、过渡规则的 DSL 读写 |
| **蓝图结构、元数据与网络同步** | UE 5.9 `BlueprintToolset`（变量/函数/接口/Reparent/RPC/`REP_NOTIFY`） | Aura `edit_blueprint` | `BlueprintToolset` 完整覆盖 `SetParent`、`SetVariableReplication`（自动建 `OnRep_`）与 `SetEventReplication`；改变量 `specifiers`（Category/Tooltip）可用 Aura `edit_blueprint`（配 `type_hints`） |
| **项目资产地图与对象属性 JSON** | UE 5.9 `AssetToolset` + `ObjectToolset`（`ListProperties` → `GetPropertySchema` → `Get/SetProperties`） | Aura `ue_ins.query_unreal_project_assets` / `get_asset_meta` / `get_asset_structs` / `get_blueprint_material_properties` / `ue_ed.get_blueprint_component_properties` | UE 5.9 提供完整引用拓扑 + JSON Schema 读写；查蓝图组件/材质属性、嵌套结构体或关键词速查可用 Aura 互补 |
| **材质与材质实例** | UE 5.9 `MaterialToolset` / `MaterialInstanceToolset` | Aura `create_edit_material`（先 `fetch_material_best_practices`） | UE 5.9 自带表达式图查询、统计与 `DiffMaterial`；Aura 封装了按操作派发的快捷编辑 |
| **UMG / MVVM / CommonUI** | **编辑与静态分析**：UE 5.9 `WidgetBlueprintEditorSubsystem` + `WidgetStaticAnalysisToolset` + `MVVMToolset` + `CommonUIToolset`<br>**活体快照与离屏渲染**：Aura `render_widget` + `ui_snapshot` + `get_widget_property_in_pie`<br>**活体点击与下拉框操控**：UE 5.9 `WidgetFinder` + `WidgetExecutor`（`ActivateWindow` / `Click` / `SelectOption`） | Aura `ui_perform` / `ui_wait_for` | UE 5.9 强在静态绑定图、MVVM、CommonUI 及自带窗口前置与下拉框选值的 Slate 执行器；Aura 强在无 PIE 离屏渲染与 `ui_snapshot` 几何树 |
| **MetaSounds / Niagara / PCG / StateTree / Sequencer / ControlRig / IKRig** | UE 5.9 对应原生 Toolsets + 引擎内置 `AgentSkillToolset` | Aura `lock_vfx_plan` / `lock_edit_plan` / `fetch_niagara_skill` / `fetch_audio_skill` | UE 5.9 工具粒度和官方技能覆盖最全（如 Niagara 46 工具、PCG 75 工具、StateTree 49 工具、MetaSound 列表批建） |
| **关卡 Actor 读写** | 编辑态：UE 5.9 `LevelToolset` / `ActorToolset` / `WorldPartitionBlueprintLibrary`<br>PIE 活体场景：Aura `survey_pie_scene` / `pie_scene_edit` | 互为补充 | 编辑态全走 UE 5.9 原生工具（Aura 的 `find_level_actors`/`edit_level_actors` 属 `epic_tools_disabled` 已屏蔽）；PIE 运行时批改用 Aura `pie_scene_edit` |
| **UV 展开、贴图烘焙与本地法线** | Aura `check_uv_mapping` / `auto_uv` / `bake_*` / `derive_normal_map` | UE 5.9 `StaticMeshToolset` / `TextureToolset` | Aura 封装了完整的 Modeling Mode AutoUV + Bake 与纯本地无 AI 法线派生 |
| **PIE 实机自动化验收与视觉测量** | **按 Token Efficiency 与产出最大化自由择优**：<br>• **本地 PIE 代理（0 额度）**：由当前主模型驱动 Aura `ue_ed` 本地 PIE 工具链（`start_pie`、`run_verification_sequence`、`capture_pie_frame`、`start_pie_recording`、`measure_image`、`stop_pie`）<br>• **云端 Autopilot（按需）**：Aura `ue_ed.verification_agent` | **补充 / 离线回退**：UE 5.9 `RewindDebuggerToolset` / `UMGDebuggerSubsystem` / `CommonUIToolset`；当 `app.tryaura.dev` 离线导致 `ue_ed` 订阅校验阻断时，无缝切换纯本地 UE 5.9 `EditorAppToolset.StartPIE/StopPIE` + `InputToolset.ApplyInput` + `SceneCaptureToolset.CaptureGameViewport` + `PythonScriptingTools` + `Engine.LogSubsystem` | 定点回归、输入/位移/数值校验、连续多次 PIE 启停与逐像素调参优先本地 `ue_ed` 套件（秒级闭环、Token 省、不锁物理键鼠）；长链路自主探索 Playtest 或需独立云端 `<Video>` 报告时按需调用 `verification_agent`（额度不足/报错自动回退本地）；断网/订阅校验异常时直接走 UE 5.9 原生 PIE 闭环不断档 |
| **Fab 资产检索与安装** | UE 5.9 `FabToolset.FabToolset`（搜索市场/个人库并直接安装免费或已购资产进编辑器） | Aura `ue_ed.search_fab` / `add_fab_asset_to_project`（仅打开浏览器） | UE 5.9 `FabToolset` 直连用户 Fab 会话且支持一键安装 `unreal-engine`/`glb`/`fbx`/`metahuman`；展示必原样附带 `fabUrl` |
| **编辑器 Python 批处理与自动化沉淀** | 批量资产/场景处理、规范巡检、跨工具链协同与结果聚合：UE 5.9 `PythonScriptingTools`（`read_me` → `search_symbols`/`get_symbol` → `execute_python` 内调 `call_tool`） | 单步只读/写入：Aura `ue_ins.execute_unreal_python_readonly` / `ue_ed.execute_unreal_python` | UE 5.9 覆盖音频/MetaSounds/建模/物理/Niagara/材质/PCG/网络/UI/Sequencer/动画全领域 Python API，适合沉淀确定性、可复用的团队自动化脚本 |
| **C++ 源码与编译** | 读写代码：Antigravity 原生文件工具<br>函数体快速热重载：Aura `ue_ed.trigger_live_coding`（秒级，不跨重启）<br>持久落盘主 DLL / 头文件与 `.Build.cs` 改动：Aura `ue_ed.rebuild_and_restart_editor` | Aura `create_cpp_module` / `recompile_unreal_project`；当 `app.tryaura.dev` 离线导致 `ue_ed` 不可用时，优雅关闭编辑器后直调本机 `<EngineRoot>\Engine\Build\BatchFiles\Build.bat <Target> Win64 Development -Project="<uproject>" -WaitMutex` 编译并重开编辑器 | 避免通过带 UI 确认弹窗的 MCP 写源码；UE 5.9 `unreal_mcp` 的 `LiveCodingToolset` 存在 `Tool not found` 路由问题；Live Coding 补丁重启即失，需持久生效务必走 `rebuild_and_restart_editor`（或离线 `Build.bat`）更新磁盘主 DLL |
| **性能分析与 Insights 巡检** | 实时帧/GPU Pass 树/CSV 聚合：UE 5.9 `StatsToolset` + `GpuProfilerToolset` + `CsvProfilerToolset` + `MemoryToolset`<br>深度 Trace 抓取与分析：已接入 `antigravity-aura_insights_mcp`（`-mcp-proxy` 含 `trace-live`/`trace-cpu`/`trace-gpu`/`trace-memory`/`trace-assets`/`trace-net`） | 长时 CSV 录制与统计汇总：Aura `start_profiler_capture` / `stop_profiler_capture` / `analyze_profiler_capture` | 覆盖「自动采集 Trace/CSV → 结合代码上下文根因分析 → 沉淀团队性能巡检模板与 CI/CD 回归」全闭环（Aura 的 `sample_frame_stats`/`inspect_profiler_capture` 属 `epic_tools_disabled` 已屏蔽） |
| **知识库与官方指南** | **先查** UE 5.9 `ToolsetRegistry.AgentSkillToolset`（80+ 引擎官方 5.9 Skills） | **再补** Aura `fetch_*_best_practices` / `fetch_understandings` | UE 5.9 内置 Skill 与当前引擎 API 100% 对齐，Aura 指南补充实战坑点与 Python 惯用法 |

---

## 2. 跨 MCP 协作 7 条铁律（防脏状态、防锁死、防翻车）

1. **跨通道切换写同一资产前，必须先编译并保存**
   - 切忌刚用 UE 5.9 `BlueprintDslToolset.Edit` 改完蓝图还没编译落盘，转头又用 Aura `edit_blueprint` 改同一个蓝图（反之亦然）。
   - 切换 MCP 通道前统一执行 `CompileBlueprint` + `SaveAsset`（或 Aura `compile_blueprint`，零错误编译自动保存），保证两边读到的都是同一份已提交状态。

2. **PIE 态与编辑态严格隔离，禁止 `set_editor_property` 与 `asyncio.sleep`，结束必须 `stop_pie`**
   - PIE 运行期间，禁止调用资产/关卡持久化写入工具，也**禁止对活体 PIE Actor/Component 调用 `set_editor_property(...)`**（会触发 `PostEditChangeProperty` → `RerunConstructionScripts()`，静默重置蓝图实例变量、`Transient` C++ 指针与 `AnimInstance`）；需要临时调 PIE 场景用 `pie_scene_edit`，驱动状态用 `simulate_key_press` / `inject_input_action` / `UFUNCTION`。
   - 验证 Tick 驱动的曲线、弹簧或短脉冲时，**不要在 `execute_python` 中用 `await asyncio.sleep()` 等帧**（不会推进 `UActorComponent::TickComponent()`，且跨轮次思考会吃掉短时间轴），改用单次 `ue_ed.run_verification_sequence` + `start_state_recording` / `wait_pie_seconds`。
   - **FPS 仰俯角测试必传 `rotation_target="controller"`**：调用 `ue_ed.set_player_transform` 时，默认 `rotation_target="both"` 会同时将 `pitch` 写入 `Pawn.ActorRotation` 与 `ControlRotation`；对 `bUseControllerRotationPitch=false` 且带程序化脊椎俯仰（如 `ABP_ArmsProcedural`）的第一人称角色，会叠加胶囊体倾斜 + 脊椎俯仰（`2.0x` 双倍倾角）误导排错。水平传送请传 `pitch=0`，测试仰俯视角一律指定 `rotation_target="controller"`。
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

5. **Graph DSL 严守“小作用域 + 增量 Edit + 统一编译 + 防重建/防遗漏”**
   - 读大图优先按单入口 `Scope`（`EventGraph/EntryName`）读；小修改优先用 `Edit`（传最新 `Revision`）保原布局；即使整段重写用 `Write`，也要限定到目标入口 `Scope`，不要无作用域全图重排。
   - **警惕 `full-rebuild path` 重建风险**：若 `BlueprintDslToolset.Edit` 返回 `full-rebuild path` 警告（例如某入口与同图其他入口共享节点）且图内存在 `goto` 或原本不合流到 `if` 后续语句的分支，全量重建可能将该分支末尾错误接入后续语句，导致运行时 `Infinite script recursion`。遇此警告不得直接信任重建结果，应还原资产并改用 `BlueprintToolset` 节点级原地替换（`FindNodes` → `GetNodeInfos` → `CreateNode` → `ConnectPins` → `DeleteNode`）。
   - **删除旧成员与清理硬依赖两步兜底**：`BlueprintDslToolset.Read` 仅序列化入口可达子图（不会暴露断开的孤立死节点），且对含 `Debug Key` / `Get IA_*` 等未解析节点的蓝图整资产 `Read` 会直接报错。因此：① 删除函数/变量前，跨蓝图排查调用点必须以 `BlueprintToolset.FindNodes` + 全量引用方 `CompileBlueprint` 兜底，绝不把 `Read` 报错跳过当作“无调用”；② 清空蓝图逻辑以切断硬依赖后，务必用 `BlueprintToolset.FindNodes` 扫清 `EventGraph` 中的孤立死节点，再调 `AssetToolset.GetDependencies` 确认脏引用已清零。
   - 一次逻辑任务内的所有声明（变量/函数/接口）与图体改动全部完成后，最后统一 `CompileBlueprint` 一次。

6. **零额度与版本/备份归档红线不妥协**
   - 已纳入 Git 跟踪的 UE 工程，改动 `.uasset` / 源码 / 配置前先核验工作区干净或建立安全点 `git commit`（替代逐次拷入 `03_Backup`）；重要里程碑用 `scripts/archive-ue-milestone.ps1` 输出剔除缓存的干净快照到 `E:\Unreal_Projects\00_项目备份`；仅未纳入 Git 的资产/非 Git 工程以及插件/Skill/配置改动保留备份至 `D:\02 GameDev\03_Backup\Aura\<月份>月\<task>\<timestamp>\`（绝不放进 `Content/`）。
   - 绝不试图绕过 `AURA_MCP_HIDDEN_TOOLS` 调用云端付费代理，也绝不绕过 Aura 宿主鉴权强连内部私有端点；Autopilot 运行期间禁止对同一工程执行任何写入。

7. **修改 `MaterialParameterCollection`（MPC）严禁覆盖参数 `Id`（GUID），且禁止在 UE 5.9 中在线触发材质 `IsMasked(): false → true` 转换**
   - `UMaterialExpressionCollectionParameter` 按 `ParameterId`（GUID）而非参数名绑定 MPC；若用 Python 重建 `scalar_parameters` / `vector_parameters` 数组，会生成新的随机 GUID，编辑器重启后引用该 MPC 的材质将全部失联（`ParameterName = None`）并触发 SM6 编译失败回退 `DefaultMaterial`。
   - 修改 MPC 默认值优先用 `EditorToolset.ObjectToolset.SetProperties` 定点写下标路径（如 `scalarParameters[i].defaultValue`），若整组写回务必原样携带既有 `id`；修改保存后对引用材质执行 `ReloadAsset` + `MaterialToolset.Recompile`，并用 `Engine.LogSubsystem` 检查 `LogMaterial` 确认零编译失败。
   - **UE 5.9 `ue_ed.create_edit_material` 的 `TShadowDepthPSCombined` 崩溃红线（实测）**：在 UE 5.9 编辑器内，无论是将 `Opaque` 材质切为 `Masked` 后连入 `OpacityMask`、给未连 `OpacityMask` 的 `Masked` 材质初次连线，还是对已连 `OpacityMask` 的 `Opaque` 材质执行 `set_blend_mode="Masked"`，都会在 `AuraMaterialCommands` 内部触发 `MaterialShader.cpp`（`missing expected shader type TShadowDepthPSCombined`）断言崩溃。规避方案：需要新建带动态 `OpacityMask` 的材质时，用 `EditorAssetLibrary.duplicate_asset` 克隆一个已有 `IsMasked()==true` 的 Masked 母材质，保持 `OpacityMask` 不断开的前提下替换其余引脚/参数即可零崩溃。

---

## 3. Token 与执行效率优化实践

- **属性勘察两段式**：永远先调轻量的 `ObjectToolset.ListProperties` 看属性路径与数组/Map 元素数，再针对具体 `Root` 路径按需调 `GetPropertySchema` 或 `GetProperties`；绝不对复杂 Actor/蓝图整对象无过滤拉全量 Schema。
- **蓝图探索先目录后入口**：先 `BlueprintToolset.ListGraphs` / `ListEvents` / `ListFunctions`（或 `get_asset_meta`）锁定目标函数/事件，再按 `GraphName/EntryName` 精准读 DSL，避免一次把几千行 EventGraph 灌进上下文。
- **PIE 验证合并往返**：能用一次 `run_verification_sequence` 跑完的“输入 → 等待 → 读状态 → 抓帧”，就不要拆成 6 次串行工具调用。
- **结构优先于截图**：验 UMG 优先用 `ui_snapshot`（轻量文本树+几何）；验位移/朝向/状态优先用 `get_player_transform` / `start_state_recording`；只有在验渲染效果、材质亮度、遮挡、准星/激光偏移时才抓帧并配合 `measure_image` 量化，录屏后用 `attach_pie_frames` 按需抽关键帧。
- **批量操作下沉到编辑器内 Python**：涉及超过 3 个资产的批量排查或同构修改，用 UE 5.9 `PythonScriptingTools` 写一段短脚本在编辑器内部调 `call_tool` 完成，并只把精简 JSON 汇总返回给模型。注意 Unreal Python 中 `unreal.Rotator(roll, pitch, yaw)` 位置参数顺序与 C++ `FRotator(Pitch, Yaw, Roll)` 相反，构造旋转量务必使用关键字参数 `unreal.Rotator(pitch=..., yaw=..., roll=...)` 并在修改后回读校验。
- **静默探活**：确认编辑器连接优先用 `get_editor_status`（零副作用），需要读取当前选中项时才调用 `get_unreal_context`（后者可能导出预览截图）。

---

## 4. 八套端到端“黄金组合拳”Playbook

### Playbook 1：角色输入 / 移动失灵（如 WASD 无响应）
1. **先查日志排除宿主层拦截（高发坑点）**：先查 `Saved/Logs/<Project>.log` 或 `Engine.LogSubsystem` 中的 `LogAura.*Autopilot`、`LogAuraGamerMedia` 与 `LogWindowsTextInputMethodSystem`：
   - 若日志出现 `LogAura: [Autopilot] While the run plays, your keyboard, mouse and gamepads don't reach the game...` 且伴随 `MouseCaptureMode -> NoCapture` / `MouseLockMode -> DoNotLock`，说明云端 Autopilot 后台录制尚未收尾（强制拦截所有手动 PIE 物理键鼠，连英文输入法也会失效），等待 `LogAuraGamerMedia: Recording stopped` 或重启编辑器即可恢复；
   - 若频繁出现中文 TSF/IMM32 输入法激活（如 `简体中文(中国大陆) - 微软拼音 (TSF IME)`），重点排查是否被 Windows IME 吞掉 `WM_KEYDOWN`，以及项目 IME 防护 C++ 代码是否只做过 Live Coding 热补丁而未编译进主 DLL（对比 `.cpp` 与 `Binaries/Win64/UnrealEditor-<Module>.dll` 修改时间）。
2. **静默摸底**：`ue_ins.get_editor_status` → `AssetToolset.FindAssets` 找角色蓝图、PlayerController、IMC → `ue_ed.get_input_mapping_context_keys` 查键位与 Modifier → `BlueprintDslToolset.Read`（含 `Debug Key`/`Get IA_*` 拒读时退回 `ue_ins.get_asset_graph`）按入口读 `IA_Move` 与 `BeginPlay`（确认 `AddMappingContext`、`SetInputMode_GameOnly`、`MaxWalkSpeed`）。
3. **PIE 三分定因**：`start_pie` → `get_player_transform` 记初始坐标 → 单次 `run_verification_sequence` 依次测 `simulate_key_press("W")` 与 `inject_input_action(IA_Move)` + `ui_snapshot` / `SlateDebugger.SlateDebuggerSubsystem` / `CommonUIToolset` 查焦点路由：
   - **两者都不动** → 移动逻辑 / `CharacterMovement` / 碰撞卡死 / Pawn 占有（Possess）有问题；
   - **`inject_input_action` 能动但 `simulate_key_press` 不动** → IMC 未添加到子系统、键位映射错、或 UI / `SetInputModeUIOnly` 抢走了键盘焦点；
   - **两者都能动，但用户物理键盘 WASD 不动** → 宿主/系统层拦截（Aura `[Autopilot]` 后台录制未收尾、Windows 中文 IME 吞键、主 DLL 过旧未含 IME 防护、或视口未获焦）。
   - 测完立即 `stop_pie`。
4. **安全点、修复与回归**：确认 Git 安全点（未入 Git 资产先备份至 `03_Backup`）→ 修复逻辑/映射/IME 防护（C++ 需持久化交付时调用 `ue_ed.rebuild_and_restart_editor` 更新磁盘主 DLL）→ `run_verification_sequence` 实测 W/A/S/D 四向位移（涉及 IME 防护时额外连测两次 PIE 确认解除与恢复日志成对且无泄漏）→ `stop_pie` → 分层汇报。

### Playbook 2：组件偏移 / 材质过曝 / 视觉 Bug（如枪械红外线位置与亮度）
1. **属性与着色器定位**：先查 `Engine.LogSubsystem(logCategory="LogMaterial")` 排除材质编译失败回退 `DefaultMaterial`（尤其是引用了 MPC 的材质），再用 `ue_ed.get_blueprint_component_properties` + `ue_ins.get_blueprint_material_properties`（或 UE 5.9 `ObjectToolset.GetProperties`）读取挂载 Socket、RelativeLocation/Rotation、以及材质实例 / MPC 参数。
2. **建立基线与实机验收（按 Token 效率自由择优）**：
   - 逐像素调参、组件坐标对齐与快速前后对比，优先由当前主模型驱动 `ue_ed` 本地 PIE 套件：`start_pie` → `run_verification_sequence`（含 `set_player_transform` / `inject_input_action` / `capture_pie_frame`）→ `stop_pie` → `measure_image` 裁切并量化高亮区域 RGB/像素范围与准星相对偏移；
   - 需多视角综合验收、长链路玩法联动或独立 `<Video>` 录像报告时，保存资产、保持 PIE 关闭且不提前截图，直接调用 `ue_ed.verification_agent` 由云端 Autopilot 验收并产出 `VERDICT`（额度受限时自动回退本地）。
3. **修改与前后对比**：确认 Git 安全点（未入 Git 资产先备份至 `03_Backup`）→ 用 `ObjectToolset.SetProperties` 调组件位置，用 `MaterialInstanceToolset` / `MaterialToolset` 降自发光强度 → `CompileBlueprint` + `SaveAsset` → 复拍并用 `measure_image` 对比修复前后的数值变化。
   - **多武器/多子类共用资产须全系实拍**：凡修改跨多把武器或多种角色共用的挂点组件、配件逻辑、通用材质或 `Socket` 偏移，严禁只抽检单把枪/单个资产，必须结合 `capture_pie_frame` 逐一实拍全系子类（如全部枪械的 ADS/双持/偏移），避免漏检挂点朝向差异或 CDO 迁移归零等纯数值测试难以暴露的视觉问题。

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

### Playbook 5：C++ 源码改造与性能分析 / Insights 巡检闭环
1. **代码修改与编译分层**：
   - 若已安装 `ue5-architecture`（涉及架构重构/BP 迁 C++）与 `ue5-epic-cpp-standard`（编写/修改/Review UE C++），按优先级协同遵守规范；新增 C++ 模块前必须先说明理由与成本并获用户确认；
   - 编译/日志排错先读 `/Skills/Engine/unreal-log-triage` 或 `/Skills/Engine/unreal-build-diagnosis`；
   - 用 Antigravity 原生文件工具改 `.h`/`.cpp`（改前先确认 Git 安全点，非 Git 工程先备份至 `03_Backup`）；
   - 调试期仅改 `.cpp` 实现体 → 优先用 Aura `ue_ed.trigger_live_coding` 秒级热重载（注：UE 5.9 `unreal_mcp` 的 `LiveCodingToolset` 存在 `Tool not found` 路由问题；若在 C++ 中动态调用未静态链接的系统 Win32 API 如 `imm32.dll`/`user32.dll`/`msctf.dll`，优先使用 UE 原生 HAL `FPlatformProcess::GetDllHandle(TEXT("imm32.dll"))` + `FPlatformProcess::GetDllExport(...)` 获取 `void*`，既避免引入 `<Windows.h>` 宏污染，又天然规避 UE 5.9 MSVC `/we4191` 对 `GetProcAddress` 返回 `FARPROC` 强转函数指针的 `C4191` 编译报错）；
   - **重要**：Live Coding 仅生成临时 `.patch_N.exe`，**重启编辑器后即失效**；凡需跨重启持久生效的 C++ 交付，以及改了 `UCLASS`/`UPROPERTY`/`UFUNCTION` 反射宏、类内存布局或 `.Build.cs` 时，必须调用 Aura `ue_ed.rebuild_and_restart_editor` 完整重编并核对 `Binaries/Win64/UnrealEditor-<Module>.dll` 时间戳已更新，随后在重启后的新进程中做一次零热补丁回归。
   - **UE 5.9 Cascade C++ 模块拆分提示**：UE 5.9 已将旧 Cascade（`Particles/ParticleSystem.h`、`UParticleSystem`、`UCascadeFunctionLibrary::SpawnEmitterAtLocation/Attached`）从 `Engine` 拆分到内置插件模块 `CascadeRuntime`；C++ 迁移涉及旧 Cascade 粒子特效时，须在 `.Build.cs` 的 `PublicDependencyModuleNames` 中加入 `"CascadeRuntime"`，并改用 `#include "CascadeFunctionLibrary.h"` + `UCascadeFunctionLibrary::SpawnEmitter*`（而非 `UGameplayStatics::SpawnEmitter*`）。
   - **UE 5.9 `USaveGame` 重命名与 `[CoreRedirects]` 避坑**：`UGameplayStatics::LoadGameFromMemory` 读取 `.sav` 头部 `SaveGameClassName` 时直接走 `UClass::TryFindTypeSlow` / `LoadObject`，**不会自动查询 `[CoreRedirects]`**；重命名 C++ `USaveGame` 子类后，应在自定义存档加载入口先读 `.sav` 头部字符串并用 `FCoreRedirects::GetRedirectedName(ECoreRedirectFlags::Type_Class, FCoreRedirectObjectName(OldClassName))` 解析目标类，反序列化成功后再静默 `SaveGameToSlot` 回写新格式，避免既有存档失效。
   - **C++ `uint8`/`UENUM` 与蓝图 `UserDefinedEnum` 桥接必先核实字节序**：历史上增删过条目的 `UserDefinedEnum` 其内部名 `NewEnumeratorN` 后缀常与底层 `uint8` 索引不一致（例如 `0=NewEnumerator1`, `1=NewEnumerator0`）；任何跨 C++/BP 的字节值互操作（如 FOV/握把/姿态切换）之前，必须先调用 `EditorToolset.UserDefinedEnumToolset.GetEnumerators(enum=...)` 实查 `index / value / displayName` 映射表，禁止凭 `NewEnumeratorN` 编号猜测。
2. **三段式性能工程闭环（让优化经验沉淀为团队可复用能力）**：
   - **① 自动化数据与 Trace 采集**：实时定位瓶颈线程与 Pass 用 UE 5.9 `StatsToolset`（`GetFrameTimings` / `GetFrameTree`）+ `GpuProfilerToolset.TriggerGPUProfile` + `MemoryToolset.GetProcessMemory`；长时 CSV 用 Aura `start_profiler_capture` → 复现场景 → `stop_profiler_capture`；深度 `.utrace` 录制与客户端会话管理直接用 `antigravity-aura_insights_mcp`（先 `describe_toolset("trace-live")` → `trace_targets` 锁定目标进程 → `trace_start` → 复现场景 / `trace_bookmark` → `trace_stop` 自动加载）。
   - **② 结合源码上下文辅助根因分析**：用 `insights_mcp` 的 `trace-cpu` / `trace-gpu` / `trace-memory` / `trace-assets` / `trace-net`（或 UE 5.9 `CsvProfilerToolset` 看 P95/P99 与尖刺帧）对照对应蓝图 Graph DSL / C++ 源码给出精确优化建议；分析完毕调用 `trace-session.trace_close` 释放大 Trace 内存。
   - **③ 沉淀团队性能巡检与 CI/CD 回归模板**：将关键预算指标（帧耗时、Game/Render/GPU 上限、DrawCall、内存峰值、LOD/Shader 检查）整理为项目内可复用 Python 巡检脚本与阈值配置，配合 `/Skills/Engine/unreal-headless-run` 接入日常性能回归。

### Playbook 6：Python 自动化管线与批量规范巡检（含 Fab 资产引入）
1. **先查 API 与规范，杜绝盲写**：
   - 若涉及资产命名规范检查，协同读取已安装的 `ue5-epic-cpp-standard` 资产命名指南；若涉及目录规划，协同读取 `ue5-architecture` 的目录规范；
   - 首次调用 `PythonScriptingTools.execute_python` 前先调 `read_me`，不熟悉的 UE 5.9 API（音频、MetaSounds、建模、物理、Niagara、材质、PCG、网络、UI、Sequencer、动画等）先用 `search_symbols` / `get_symbol` 核实真实签名（构造旋转量务必使用关键字参数 `unreal.Rotator(pitch=..., yaw=..., roll=...)`）。
2. **先 Dry-Run 审计，再安全点与批处理执行**：
   - 批量操作（命名校验、材质替换、LOD 检查、关卡批量清理、元数据/标签补全）**先跑只读 Dry-Run** 输出命中清单与影响面；
   - 确认范围并建立 Git 安全点（未入 Git 资产先备份至 `03_Backup`）后，通过单段 `execute_python`（可内部组合 `call_tool`）确定性执行并只返回精简 JSON 统计结果。
3. **沉淀复用脚本与跨工具链协同**：
   - 对高频重复流程，经用户同意将脚本沉淀到项目受控脚本目录（如 `Tools/UnrealAutomation/`，绝不放进 `Content/`），便于手动一键复用或结合 `/Skills/Engine/unreal-headless-run` 接入 CI/CD；
   - 如任务需要引入外部素材，优先走 UE 5.9 `FabToolset.FabToolset`（`SearchFabMyLibrary` / `SearchFabListings` → `GetFabListingDetails` → 用户确认后 `InstallFabListing`），报告必原样保留 `fabUrl`。

### Playbook 7：进阶 Audio Design 最佳实践、音频缺失全量审计、声画同步（AV-Sync）与实机录波 / DSP 频谱 / 听感闭环验收
1. **总线拓扑、路由、声道上限与全量缺失音频覆盖审计（先治本、先查全，绝不靠 Limiter 硬压或凭抽查放行）**：
   - **Submix 动态分层、砖墙限幅器防 LookAhead-Release 过冲、并发上限与声道保护**：`SFXSubmix` 仅挂总线压缩器（如 `DYN_SFX_MasterPunch`：`Compressor`, `Threshold=-11 dB`, `Ratio=3.0`, `Attack=6 ms`, `Release=80 ms`, `LookAhead=3 ms`），`MainSubmix` 仅挂砖墙限幅器（`LIM_MasterBrickwall`：`Limiter`, `Peak`, `LinkMode=Peak`, `Ratio=40.0`）。**UE 5.9 `FDynamicsProcessor` 实测高危坑**：该类内部直接将未延迟的 `Gain[t]` 乘到延迟后的 `x[t - LookAhead]` 上且无 Peak-Hold 阶段；当 `bAnalogMode=False`（引擎采用 `DigitalTimeConstant=4.605`）且配 `LookAhead=5 ms`、`Release=45 ms` 时，包络在 5 ms 预读窗内会衰减 `e^(-4.605*5/45)=0.60`（造成高达 **`+4.44 dB` 瞬态过冲**并冲破天花板硬削波）。正确配法应控制 **`LookAhead <= 1.0 ms`（如 `0.8 ms`）、`Attack <= LookAhead`（如 `0.8 ms`）、`Release >= 250 ms`（如 `260 ms` 数字模式，或 `AnalogMode=True` + `Release >= 100 ms`）**，将过冲压至 `<= +0.12 dB`；同时注意 `OutputGainDb` 叠加在 `ThresholdDb` 之后（如 `Threshold=-1.5 dB` + `OutputGain=-1.0 dB` 锁定 `-2.5 dBFS` 稳态真峰值上限）。UE 5.9 Python 无法直接修改 `USoundSubmix.parent_submix`，需通过 C++ 静态辅助函数调用 `ChildSubmix->SetParentSubmix(ParentSubmix, true)` 构建多层母带树。严禁两级硬压缩串联压扁瞬态。同时在 `Config/DefaultEngine.ini` `[/Script/WindowsTargetPlatform.WindowsTargetSettings]` 提高 `AudioMaxChannels=64`，并为高频连发枪声、弹着点与 UI Hitmarker 挂载 `STOP_OLDEST` 类型的 `USoundConcurrency` 并发上限（如 Fire=10、Impact=8、Hitmarker=2），将换弹/机械 Foley `SoundWave` 全量设为 `Priority >= 50` + `VirtualizationMode = PLAY_WHEN_SILENT`（本地 1P `UAudioComponent->Priority = 100`），彻底杜绝全自动清匣期间 64 声道被抢光触发 Voice Stealing 销毁非循环换弹 Foley（默认 `RESTART` 会在被抢占时直接杀掉非循环声道）。
   - **防范引擎后置 Reverb 绕过限幅器削波**：`SoundClass.default2d_reverb_send_amount` 会把 2D 湿声送入引擎默认 `MasterReverbSubmix`，在 `MainSubmix` 限幅**之后**才汇总到 `Engine MasterSubmix`；须将 2D 混响发送收敛在 `0.20–0.28` 并为 `LIM_MasterBrickwall` 预留 `-1.5 ~ -1.8 dB` 输出余量，避免室内重混响叠加干声产生 `0.00 dBFS` 削波。
   - **全量缺失音频覆盖审计（Zero Missing Audio Matrix）**：在动手调优前，**必须用只读 Python 递归扫描全工程每一把武器、角色与交互道具的完整音频覆盖面**，逐项核查并清零以下 5 类缺失/静音隐患：
     1. **静默蒙太奇**：全部 `AnimMontage`（首抽 `Initial_Draw`、切枪 `Draw`、收枪 `Holster`、战术换弹、空仓换弹、Hipfire 与 ADS 双轨、所有弹匣/口径/配件变体、检视 `Inspect`、拉栓/压弹、切开火模式 `SwitchFireMode`、滑铲 `Slide_End`、投掷物拉环与掷出）必须验证有有效音频通知（避免仅因 Player 蒙太奇静默而 Weapon 蒙太奇漏配导致完全无声）；
     2. **静默状态机过渡 `AnimSequence`**：核查全部武器与角色 AnimBP 引用的 `Idle_to_ADS` / `ADS_to_Idle` / `Sprint_Start` / `Sprint_End` / `Slide` 序列——注意先检查对应的 `Player_*` 与 `Weapon_*` 双方，**已在一侧挂有音频通知的切勿在另一侧重复添加造成双层叠音**，双方皆静默的须补齐 `AnimNotify_PlaySound`；
     3. **蓝图 CDO / 配件变体数组断槽**：核查各武器蓝图默认槽位与自定义配件数组（如 `custom_anim` 的 ADS 换弹数组长度是否与 Hipfire 数组对齐），防止装上扩容弹匣后 ADS 换弹退回错误或空槽位；
     4. **被误裁切截断的蒙太奇**：核查每个蒙太奇 `SequenceLength` / `AnimSegment.animEndTime` 是否小于源 `AnimSequence` 时长（如 4.13s 换弹蒙太奇被误裁成 3.0s 切掉整段拉套筒）；
     5. **`SoundClass = None` / 错类与 `PRIME_ON_LOAD` 缺口**：递归扫清全部 `SoundClass = None` 或误归类（如把机械开关声归入 `SC_Weapons` 造成枪声级巨响），并将所有高频/短时音频（`< 6.5 s`）统一置为 `PRIME_ON_LOAD` 消除首次播放解码空白。
   - **MetaSound 增益与参数守则**：`MetaSoundSource` 的 `Wave Player` 直接读原始 PCM 并**忽略 `USoundWave::Volume`**，武器响度层级须在 MetaSound 内部 Mixer 或调用侧 `FireVolumeMultiplier` 上精确标定；避免直接复用缺少运行时输入参数（如 `Speed`/`IsPlayer`）的模板 MetaSound（如 Lyra 脚步），应补齐参数或改用独立干净的 `SoundCue`。
2. **声画同步（AV-Sync）全链路审计与治理（杜绝音画错位、随机漂移、静默闷糊与幽灵音效）**：
   - **WAV 前导静音精细裁剪（单发必剪，烘焙多事件 Foley 严禁误剪！）**：全量导出/扫描单发瞬态音效（枪声、空仓扳机、脚步/起跳/落地、弹壳/命中、单事件开关/切枪/收枪）的真实 PCM 起振时间，凡前导静音 `> 25 ms` 的非刻意留白单发音效无损裁剪（加 `3–5 ms` 淡入防爆音）并重导，重导前后快照并完整恢复 `USoundWave` 全部元数据（`sound_class_object`/`volume`/`pitch`/`attenuation_settings`/`looping`/`sound_submix_object`/`concurrency_set`/`loading_behavior`）。**铁律：严禁对与动画时间轴 1:1 烘焙的多事件长/中段 Foley（换弹、首抽、检视、拉栓/压杆循环等）执行自动前导静音裁剪**——其开头 50–900 ms 留白往往是刻意对齐举枪/抬手动作的时间轴偏移，一剪即全轨提前错位！若缺失某动作的烘焙长轨（如双击霰弹换弹/检视），须按骨骼关键帧时间戳将工程已有真实金属/木托 Foley 无损拼接至精确时刻（48 kHz 16-bit 立体声、`read_file` 直听验收后再导入）。
   - **武器换弹 / 拉栓 / 检视骨骼对轨、延迟通知相对偏移与 1P 2D 立体声铁律**：
     - 逐一提取各武器弹匣（`Mag`/`Mag_1`/`Mag_2`）、套筒/枪机（`Slide`/`Bolt`）及玩家手臂动画的真实骨骼关键帧，与对应 `AnimMontage` 通知时刻 + 烘焙 `SoundWave` 能量峰做毫秒级对轨（目标 `|Δt| ≤ 30–50 ms`）；
     - **严禁对长时烘焙多事件 Foley（如 2–6 s 换弹轨）施加随机 Pitch 偏移**（±3% 音高在 4 s 尾段会累计 ±120 ms 错位），须锁定按蒙太奇真实 `Montage_GetPlayRate()` 播放；
     - **延迟触发 `AnimNotifyState` 必须按相对偏移续播**：不得直接把 `Montage_GetPosition()` 传给 `StartTime`（当通知起点 `NotifyT0 > 0`，如 `0.08s/0.10s/0.16s/0.95s` 时会直接砍掉音频前段）；须反射匹配当前蒙太奇中对应 `NotifyEvent.GetTriggerTime()` 算 `RawOffset = max(0, MontagePos - NotifyT0)`，且 `<= 35 ms` 归零保留首帧瞬态；同时**彻底移除陈旧蓝图字段 `StartPositionAnim` 回退读取**并在 `Complete Reload` 中显式清零，防 ADS 换弹结束后污染下一次 Draw/Holster/Sprint_End；
     - **Hipfire↔ADS 无缝续播双保险**：UE 动画切蒙太奇常先派发旧蒙太奇 `NotifyEnd` 再派发新蒙太奇 `NotifyBegin`；须在 `EndSyncedWeaponFoley` 中使用 `~40 ms` 延迟停播定时器 + 引用计数，并在 `BeginSyncedWeaponFoley` 的全新重播判定 `bIsFreshRestartFromZero` 中强制要求 **`IsValid(ActiveMontage)`**（防 ADS 退出单帧混合返回 `ActiveMontage == nullptr` 时误从 `0s` 重放）；
     - **本地第一人称机械 Foley 必须走非空间化 2D 立体声（`SpawnSound2D`）+ `SC_WeaponFoley.bApplyAmbientVolumes = false`**：严禁将本地玩家换弹/检视/首抽挂在 `FirstPersonMesh` 上走 3D `SpawnSoundAttached`——程序化晃动/后坐力骨骼（如 `SwaySocket`）在掉帧或靠近室内外 `AudioVolume` 门洞时会跨出体积边界，被引擎误判为 `Exterior` 施加 `ExteriorVolume (0.34) + ExteriorLPF (250 Hz)` 导致实机 `-17 dB` 闷糊近乎失声！本地走 `SpawnSound2D` 既保留左右手机械操作立体声像又 100% 免疫门洞与距离衰减，远端/AI 角色仍走 `SpawnSoundAttached + ATT_Weapon_3D` 彻底隔离。同时检查 AnimBP 中 `ModifyBone`（如空仓挂机套筒锁定）须置于 `Slot` 节点**之前**，避免动画槽被硬覆盖导致有声无画。
   - **脚步与移动 1:1 帧同步（淘汰 Tick+Delay 伪脚步）**：禁止用输入轴非零 + `Delay` 计时器驱动脚步声（易产生停步幽灵步、顶墙空踩、起跳空步、滑铲/匍匐重步及渐进相位漂移）；改用自定义 `UAnimNotify` 精确打在第一/第三人称移动动画（Walk / Sprint / Crouch）真实脚掌落地帧，并在 C++ 回调中严格门控 `!IsFalling && IsMovingOnGround && !IsSliding && !IsProning && Speed2D >= 阈值` + 混合空间防双触发冷却（如 `0.15–0.18 s`），同步用实际接地速度门控腿部 AnimInstance 移动输入与武器晃动，并补齐各物理材质（Default/Concrete/Wood/Gravel/Metal）Jump/Land/EndSlide 缺失槽位。
   - **物理交互与延迟驱动对齐**：抛壳落地声严禁使用硬编码 `Delay(0.8–1.2 s)`，须开启刚体碰撞通知改由 `ReceiveHit`（`DoOnce`）在真实着地瞬间与命中坐标发声；门关闭判定容差收紧至 `≤ 2.5°` 防半开提前响锁声；投掷物碰撞与伤害/耳鸣增益严格做 `FClamp` 防低帧率速度异常爆音；拉环/投掷手部与道具蒙太奇 `BlendOut` 时长对齐。
3. **真实可听的 DSP 效果与空间声学设计**：
   - **爆炸震荡 / 水下闷削优先走 Submix 硬件级低通**：UE 5.9 `USoundMix` 的 `AudioEQEffect` 既难在 Python 编辑又易对 MetaSound 闷削不足；改用 `SoundSubmixEffectFactory`（`sound_effect_submix_preset_class = SubmixEffectFilterPreset`）新建 24 dB/oct `LADDER` `LOW_PASS`（推荐 **`195 Hz, Q=0.78`**——注意过高 `Q=1.4` 配合 `420 Hz` 会在 `300–450 Hz` 产生谐振峰反致质心超 `250 Hz`），运行时通过 `UAudioMixerBlueprintLibrary::SetSubmixEffectChainOverride` / `ClearSubmixEffectChainOverride` **同步挂入 `SFXSubmix` 与 `AmbientSubmix`**（仅留 `SM_UI` 供耳鸣与 Hitmarker 穿透），即可实现频谱质心跌至 `~100 Hz`（`< 200 Hz`、`Pres=0%`）的真实窒息闷削听感。
   - **`AudioVolume` 室内外环境衰减必开 3D 空间化**：`AmbientSound` 的 `UAudioComponent` 必须开启 `allow_spatialization = True` 才会被 `AudioVolume` 应用 `ExteriorVolume` 与 `ExteriorLPF`（纯 2D 声源会被忽略）；同时配大范围 `non_spatialized_radius_start/end`（如 `4500/7000 uu`）与高 `falloff_distance`，兼顾室外宽立体声与进屋瞬间 `-10 ~ -15 dB` 衰减 + `< 300 Hz` 闷削。
   - **动态室内外枪声尾音**：开火时多向短射线计算 `OutdoorFactor`，室内切换紧致墙面早期反射尾音并略升音高、室外切换开阔远距尾音并略降音高，叠加 `UE_LOGFMT` 输出便于自动化回归验证。
4. **PIE 48 kHz 主总线实机录波 + 视觉对轨 → DSP 量化体检 → `read_file` 多模态直听闭环**：
   - **录波防失焦静音**：在测试/角色 `UFUNCTION` 封装 `UAudioMixerBlueprintLibrary::StartRecordingOutput(..., nullptr)` / `StopRecordingOutput(..., WavFile, FileName, SubDir, nullptr)`，录前自动保存并置 `au.DisableAppVolume = 1`，录后及 `EndPlay` 自动还原，杜绝自动化非激活 PIE 窗口录出纯静音。
   - **实机测试编排要点**：① 室内屋顶下传送传 `snap_to_ground=false` + 显式室内高度，防射线吸附至屋顶上方；② 多材质脚步与停步/顶墙测试用 `inject_input_action(IA_Move, hold_seconds=...)` + 停步后 `1.5–2.0 s` 静默观察窗，实证 **0 停步幽灵步、0 顶墙步、0 腾空/滑铲重步** 且步频与 `Player_Body_FP` 落地周期严丝合缝；③ 武器换弹与开火实测须配合 `record_burst` 抓帧，交叉核验开火声起振（`< 25 ms`）、弹匣/套筒关键帧与音频瞬态对齐（`|Δt| ≤ 50 ms`）以及换弹中途切换 Hipfire↔ADS 音轨无中断/无重播；④ 全自动枪械点射录波把 `StartFire` + `StopFire` 合并到同一次 `pie_scene_edit` 批处理，避免非激活 PIE 低帧率（~3 FPS / 333 ms 单帧）导致自动开火计时器在 1 ms 内同相堆叠多发假性削波。
   - **AAA FPS 量化验收基准（`numpy`/Node DSP 体检 + AV-Sync 对轨）**：
     - **削波、完整性与余量**：全场景严格 **`0 clips`**（`|sample| < 0.999`）、**`0 缺失音频`**（全武器首抽/切枪/收枪/战术与空仓换弹/配件变体/ADS/拉栓/检视/切开火模式 100% 实机发声覆验）、主总线峰值 **`-1.0 ~ -2.0 dBFS`**；
     - **声画同步（AV-Sync）**：单发开火/空扳机/切枪/脚步瞬态起振延迟 **`< 25 ms`**；换弹/拉栓关键机械动作与音频能量峰误差 **`|Δt| ≤ 50 ms`** 且全程 `Pitch = 1.0` 无渐进漂移；换弹中切 ADS 连续无断层；停步/顶墙/空步/滑铲重步严格为 **`0`**；
     - **环境与空间反差**：室外开阔底噪 **`-42 ~ -37 dBFS`**，进入室内/掩体 **`-10 ~ -15 dB`** 衰减且 Spectral Centroid 降至 **`< 300 Hz`**；
     - **多材质脚步**：Peak **`-20 ~ -13 dBFS`**（高于环境 `18–25 dB` SNR），Concrete / Metal / Wood 材质瞬态与频段分明；
     - **武器与 Foley 层级**：轻手枪 `<` 重手枪 `<` 突击步枪 `<` 霰弹枪 `≤` 狙击枪（单发 Peak `-6 ~ -1.5 dBFS`，Body RMS 逐级递进）；Equip / ADS / 拉栓 / 泵动 Foley 统一位于 **`-17 ~ -12 dBFS`**（低于主枪声 `10–14 dB`）；
     - **表面命中与 Hitmarker**：Concrete（低中频 `350–600 Hz`）、Metal（高频跳弹 `> 2500 Hz`、`Pres > 40%`）、Wood（空腔 `600–900 Hz`）、Body + Hitmarker（脆亮 `1500–2500 Hz`）均 `0 clips`；
     - **爆炸震荡 LPF**：峰值期 Spectral Centroid **`< 200 Hz`**、`Pres < 1%`、`Air ≈ 0%`，淡出后平滑恢复基线带宽。
   - **直听复核与闭环迭代**：跑完 DSP 脚本后，**必须用 `read_file` 逐条直听每份 WAV 并检查关键 PIE 视觉帧**，捕捉瞬态刺耳、声画微偏、混响拖尾浑浊、双层叠音或空间割裂等听感问题；只要量化、声画对轨或听感任一项未达 AAA 基准，即刻执行「建立安全点/调优 → 复录 → 再量化再直听」，绝不半途而废。

### Playbook 8：UE 5.9 版本控制（Git + 全量 Git LFS）与网盘大版本归档闭环
1. **新工程一键初始化（Azure DevOps 私有库 + 全量 Git LFS 优先）**：
   - 确认 UE 编辑器已全部保存（0 脏包），执行 `& "<antigravity-aura>\scripts\init-ue-git-lfs.ps1" -ProjectDir "<UEProjectDir>" -InitialCommit`；
   - **三条铁律**：① `.gitignore` 与 `.gitattributes` 必须以 **UTF-8 无 BOM** 写入且在 `git add -A` 前生效（否则 `.uasset`/`.umap` 会被误存为普通 Git Blob 撑爆仓库）；② 单人 UE + MCP 开发**绝不在 `.gitattributes` 加 `lockable`**（否则文件变只读会阻塞 UE Editor/MCP/Python 保存）；③ 启用 `core.longpaths=true`、`core.quotepath=false`、`credential.https://dev.azure.com.usehttppath=true`、`lfs.concurrenttransfers=8`、`http.version=HTTP/1.1`（防 Azure DevOps 网关在 HTTP/2 下对 `>250 MB` 的单文件 LFS `PUT` 报 `HTTP 413`），以及 `credential.msauthUseBroker=false` + `credential.msauthFlow=system`（防 Windows GCM 旧版内置 WebView 在 GitHub 联邦登录 Azure DevOps 时崩坏）。
   - 绑定 Azure DevOps 私有库后一次推送分支、LFS 对象与标签：`git push -u origin main` + `git push origin --tags`（微软 Azure DevOps 免费提供无限私有仓库容量与无限 Git LFS，单文件上限 50 GB，彻底规避 GitHub 100 MB 单文件与 1 GB 免费 LFS 限额）。
2. **日常迭代安全点与回滚节奏**：
   - 每次重大改造/重构/调音前先核对 `git status`（保持干净或先 `git commit` 留安全点），不再逐次手工拷贝到 `03_Backup`；
   - 某次编辑翻车（例如 DSL `full-rebuild path` 破坏蓝图连线）直接 `git checkout -- Content/...` 瞬时回滚，并在 UE 中执行 `ReloadAsset`（或重开资产）；验收通过后按功能做清晰语义化提交并定期 `git push`。
3. **网盘大版本里程碑归档（干净目录快照）**：
   - 完成关键版本/阶段封版且 Git 工作区干净后，执行：
     `& "<antigravity-aura>\scripts\archive-ue-milestone.ps1" -ProjectDir "<UEProjectDir>" -ArchiveRoot "E:\Unreal_Projects\00_项目备份" -Version "vX.Y" -Label "<milestone>" -Notes "<摘要>" -CreateGitTag`
   - 脚本自动校验磁盘剩余空间、自动剔除 `Saved/`、`Intermediate/`、`DerivedDataCache/`、`Binaries/`、`.git/` 与插件缓存（常省去 5–10 GB 缓存），在 `E:\Unreal_Projects\00_项目备份\<ProjectName>\<ProjectName>_<Version>_<YYYYMMDD>_<Label>\` 生成干净可恢复快照、写入含精确 Git Commit/Tag 与恢复步骤的 `ARCHIVE_MANIFEST.txt`、并追加至 `<ProjectName>\ARCHIVE_INDEX.md` 台账。
   - **恢复边界**：切勿直接在百度网盘同步目录内打开或编译工程；需回滚大版本时，先将目标归档快照复制到本地工作盘，再右键 `.uproject` 重新生成工程文件/编译 `Binaries`。

---

## 5. 常见故障自愈速查表

| 症状 | 优先检查与自愈动作 |
| :--- | :--- |
| `unreal_mcp` 报错 `ECONNREFUSED 127.0.0.1:8000` | 确认 UE 5.9 编辑器已启动且启用了 `ModelContextProtocol` + `AllToolsets` 插件；临时可先用 Aura `get_editor_status` 检查编辑器状态 |
| Aura 工具报错或操作落到错误工程 | 调 `get_editor_status` 与 `AssetToolset.GetAssetContentRoots` 核对当前活动工程；确认本机未同时开启多个 UE 编辑器实例 |
| 编辑工具被拒（提示 PIE 中或只读） | 调 `is_pie_active` 检查是否忘记退出 PIE，先 `stop_pie` 再执行资产/关卡写入 |
| `BlueprintDslToolset.Edit` 报 stale Revision 或 `[unknown-pin]` | 重新 `Read` 拿最新 `Revision`；用 `FindNodeReferences` + `Schema` 校验精准调用头与引脚名，切勿把面板显示名写进 DSL |
| `BlueprintDslToolset.Edit` 提示 `full-rebuild path` 后运行时报 `Infinite script recursion` 或分支连线异常 | 共享节点触发全图重建时可能错误合流 `goto` / 非合流分支；立即从备份还原并 `ReloadAsset`，改用 `BlueprintToolset` 节点级替换（`FindNodes` → `GetNodeInfos` → `CreateNode` → `ConnectPins` → `DeleteNode`） |
| `BlueprintDslToolset.Read` 把 `False` / `Is Not Valid` 合流的复位链打印在 `(if ...)` 块之后，看似 `True` 分支末端也会落入其中 | 当 `True` 分支末端的 Macro/函数节点 `then` 输出实际未连线、而多个 `False` / `Is Not Valid` 分支合流到同一后继链时，DSL `Read` 会将该后继链提升为 `(if ...)` 外的尾随语句；若直接拿该 DSL 写回可能把原本断开的 `True` 末端误连进后继链（诱发状态覆盖或无限循环）。审计或修改此类非合流多分支图时，务必以 `BlueprintToolset.GetNodeInfos` 或 `ue_ins.get_asset_graph` 核对真实 `connectedPins`，并优先使用 `BlueprintToolset` 节点级工具（`DisconnectPins` / `CreateNode` / `ConnectPins`）原地修改 |
| `BlueprintDslToolset.Read` 返回空但 `GetDependencies` 仍残留旧蓝图硬依赖 | `Read` 不显示无入口孤立死节点；用 `BlueprintToolset.FindNodes` 列出 `EventGraph` 全部节点并 `DeleteNode` 清理孤立节点，重新 `CompileBlueprint` + `SaveAsset` 后复查 `GetDependencies` |
| 蓝图已改但 PIE 行为毫无变化 | 依次排查：① 是否执行了 `CompileBlueprint` + `SaveAsset`；② 关卡里摆放的 Actor 实例是否覆盖了 CDO 默认值（查 `ObjectToolset.GetProperties` / `ResetProperties`）；③ 子类蓝图是否覆写了同名事件或属性 |
| `ue_ed.ui_perform` 点击按钮返回 `down: handled=true (SButton)` 但 `up: handled=false` 未触发 `OnClicked` | 浮动 PIE 窗口未置前（非前景窗口）时释放阶段可能丢失捕获；改用 UE 5.9 原生 `WidgetFinder.WidgetFinderSubsystem`（`StartService` → 首次查树用 `WaitForQuery` 避免 TEDS 首帧 `widgetCount=0` 竞态，后续用 `Query`）+ `WidgetExecutor.WidgetExecutorSubsystem`（`ActivateWindow` → `Click` / `SelectOption`），同时确保按钮子 `TextBlock` 为 `HitTestInvisible`，测完调用 `StopService` |
| `simulate_key_press` 没反应 | 先用 UE 5.9 `SlateDebugger.SlateDebuggerSubsystem` / `CommonUIToolset` 查是否被 UI 劫持焦点，再用 Aura `inject_input_action` 绕过按键映射做二分定因 |
| PIE 模拟按键能动，但用户物理键盘 WASD（甚至英文键盘）全部没反应 | ① 先搜日志 `LogAura.*Autopilot` 与 `LogAuraGamerMedia`：若见 `While the run plays, your keyboard, mouse and gamepads don't reach the game` + `NoCapture`，说明云端 Autopilot 后台录制未收尾，等 `Recording stopped` 或重启编辑器；② 否则查 `LogWindowsTextInputMethodSystem`（中文 IME 吞键）与主 DLL 时间戳（确认 IME 防护代码已持久化编入 DLL） |
| 之前改好的 C++ 功能重启 UE 后“回退失效” | 对比 `.cpp` 与 `Binaries/Win64/UnrealEditor-<Module>.dll` 的 `LastWriteTime`：若 DLL 更旧且存在 `*.patch_0.exe`，说明上次只跑了 Live Coding 未持久落盘，执行 `ue_ed.rebuild_and_restart_editor` 重编主 DLL |
| UE 5.9 C++ 编译报 `C1083: Cannot open include file: 'Particles/ParticleSystem.h'` | UE 5.9 已将 Cascade 拆入 `CascadeRuntime` 模块；在 `.Build.cs` 中添加 `"CascadeRuntime"` 依赖，并将 `UGameplayStatics::SpawnEmitter*` 改为 `#include "CascadeFunctionLibrary.h"` + `UCascadeFunctionLibrary::SpawnEmitter*` 后重编 |
| 重命名 C++ `USaveGame` 并配置 `[CoreRedirects]` 后旧 `.sav` 仍报 `Failed to find object` 加载失败 | `UGameplayStatics::LoadGameFromMemory` 不查 `[CoreRedirects]` 解析头部类名；改由 `LoadDataFromSlot` 读头部后用 `FCoreRedirects::GetRedirectedName(Type_Class, ...)` 解析目标 `UClass` 并反序列化，成功后静默回写升级 `.sav` |
| `unreal_mcp` 调 `LiveCodingToolset.*` 报 `Tool ... not found` | 当前 UE 5.9 `call_tool` 对该 Toolset 存在路由问题，直接改用 `ue_ed.trigger_live_coding`（调试热重载）或 `ue_ed.rebuild_and_restart_editor`（持久化重编） |
| 材质/贴花退化为灰白默认网格（`DefaultMaterial`）或 `CollectionParameter` 呈 `None` | 查 `Engine.LogSubsystem(LogMaterial)` 是否报 `Failed to compile Material`；若近期改过 `MPC`，用 `ObjectToolset.GetProperties` 核对 `scalarParameters`/`vectorParameters` 的 `id`（GUID）是否与引用材质中的 `ParameterId` 一致，恢复原 GUID 后对引用材质执行 `ReloadAsset` + `Recompile` |
| PIE 中 `execute_python` 用 `await asyncio.sleep()` 后组件 Tick 曲线没动，或 `set_editor_property` 改完一帧后状态被清空 | ① `asyncio.sleep()` 不推进 `UActorComponent::TickComponent()`，改用 `ue_ed.run_verification_sequence` + `start_state_recording` / `wait_pie_seconds` 在引擎侧采样；② `set_editor_property` 在 PIE 会触发 `RerunConstructionScripts()` 重置实例状态与 `AnimInstance`，改用真实输入（`simulate_key_press` / `inject_input_action`）或 `UFUNCTION` |
| `BlueprintToolset.RetargetNodeClass` 报 `Could not retarget K2Node_VariableGet: node type is unsupported` | `RetargetNodeClass` 不支持 `K2Node_VariableGet`；改用 `GetNodeInfos` 记录原引脚连线，再原地执行 `CreateNode("NewClass.<Prop>")` → `ConnectPins` → `DeleteNode` 替换 |
| C++ 传 `uint8` 枚举值给蓝图 `UserDefinedEnum` 后命中错误分支（如 FOV/握把错位） | 蓝图 `UserDefinedEnum` 经增删条目后 `NewEnumeratorN` 内部编号与底层 `uint8` 索引可能倒挂；调 `EditorToolset.UserDefinedEnumToolset.GetEnumerators(enum=...)` 核对真实 `value → displayName` 映射表再修正 C++ 枚举值 |
| `ue_ed.set_player_transform` 设置俯仰角后 FPS 瞄具/视角出现 `2.0x` 异常漂移 | 默认 `rotation_target="both"` 同时倾斜了胶囊体与控制器，与脊椎程序化俯仰叠加；测试 FPS 仰俯角一律传 `rotation_target="controller"`（水平传送保持 `pitch=0`） |
| UE 5.9 调用 `ue_ed.create_edit_material` 切换 `Masked` / 首次连接 `OpacityMask` 导致编辑器断言崩溃（`TShadowDepthPSCombined`） | 禁止在线触发 `IsMasked(): false → true` 转换；改用 `EditorAssetLibrary.duplicate_asset` 克隆已有 `IsMasked()==true` 的 Masked 母材质，保持 `OpacityMask` 不断开的前提下替换其他节点/参数 |
| Unreal Python 修改 `StaticMeshSocket`（位置/旋转）在编辑器重启后回退，或旋转轴错位 | ① 构造 `unreal.Rotator` 务必使用关键字参数 `unreal.Rotator(roll=..., pitch=..., yaw=...)`（其位置参数顺序与 C++ `FRotator(Pitch, Yaw, Roll)` 不同）；② 改 Socket 须依次执行 `mesh.modify()` + `sock.modify()` + `sock.set_editor_property(...)` + `save_loaded_asset(mesh, only_if_is_dirty=False)` |
| `ue_ed.ui_perform` 报 `matched 2 widgets` / 浮动 PIE 按钮 `up: handled=false`，或 `pie_scene_edit` 结构体参数解析失败 | ① 反复开关的 `UUserWidget`（`RemoveFromParent` 后尚未 GC）会让 `ui_perform(widget=...)` 命中多实例报错，且浮动 PIE 未置前时 `SButton` 释放事件易丢；优先用 UE 5.9 `WidgetFinder`/`WidgetExecutor` 或改用 `pie_scene_edit`（`call_actor_function`）直达状态入口；② `pie_scene_edit` 传 `USTRUCT` / `FTransform` 参数必须用 UE `ImportText` 字符串（如 `"(Sight=Scope,Grip=Akimbo)"`），不可传 JSON 对象 |
| Unreal Python 调 `unreal.get_editor_subsystem(unreal.SubobjectDataSubsystem)` 报 `TypeError: Cannot nativize ... (allowed Class type: 'EditorSubsystem')` | `SubobjectDataSubsystem` 继承自 `UEngineSubsystem` 而非 `UEditorSubsystem`，改用 `unreal.get_engine_subsystem(unreal.SubobjectDataSubsystem)` |
| UE 5.9 Python 调 `EditorAssetLibrary.delete_asset()` 返回 `True` 并打印 `Force Deleting 1 Package(s)`，但 `.uasset` 仍在磁盘与 AssetRegistry 中未删除（伴随 `LogObjectTools: Detected inconsistencies between reference gathering algorithms`） | UE 5.9 下 `EditorAssetLibrary.delete_asset()` 对部分 Struct/Enum/Blueprint 资产存在假阳性不删盘且不刷新级联引用；改用 UE 5.9 原生 `EditorToolset.AssetToolset.GetReferencers` + `EditorToolset.AssetToolset.Delete`（可在 `execute_python` 内按依赖顺序串行 `await call_tool(...)` 批删），删后核实 `does_asset_exist == False` 且磁盘文件已清理 |
| PIE 中途莫名退出、`launch_unreal_project` 报 `already_running` 或资产被并发覆盖（同时开了 Aura 桌面端） | 运行 `node <antigravity-aura>/scripts/check-aura-conflict.mjs` 检查是否存在活跃 Aura 桌面端竞争代理（`AuraClient/.../codex.exe`、`harness/autopilot/mcp_front.py`）；`mcp-schema-proxy.mjs` 已内置 3 秒缓存写/PIE 自动拦截。获用户授权后用 `--stop-agent-only` 仅终止竞争代理，保留 `UnrealEditor.exe` 与被动守护进程不断 MCP |
| UE 5.9 Python 构图 `MetaSoundSource` 报 `Cannot nativize 'tuple' as 'MetasoundFrontendLiteral'`，或 `build_to_asset` 触发 `Assertion failed: !IsRooted()` 崩溃，或 `find_graph_input_node('On Play')` 失败 | ① `create_float_meta_sound_literal(v)` 返回 `(MetasoundFrontendLiteral, Name)` 二元组需取 `[0]`，而 `create_object_meta_sound_literal` / `create_object_array_meta_sound_literal` 返回裸对象不可解包；② 避免 `create_source_builder` + `build_to_asset`（新启动编辑器易触发 `!IsRooted()` 崩溃），改用 `AssetTools.create_asset(..., MetaSoundSourceFactory())` + `MetaSoundEditorSubsystem.find_or_begin_building(asset)` + `set_format(STEREO)` 原地构图；③ 规范图端点名为 `'UE.Source.OnPlay'`、`'UE.Source.OneShot.OnFinished'`、`'UE.OutputFormat.Stereo.Audio:0'`、`'UE.OutputFormat.Stereo.Audio:1'` |
| UE 5.9 Python 创建 `SoundCue`（含 `SoundNodeRandom`）后同会话进 PIE 崩溃（`Array index out of bounds: 0 into an array of size 0`），或 `SoundNodeWavePlayer` / `SoundMix.eq_settings` 报属性缺失 | ① `SoundNodeWavePlayer` 在 UE 5.9 需写 `sound_wave_asset_ptr`（`sound_wave` 已弃用），`SoundNodeRandom` 须同步写 `weights = [1.0]*N`；**实测即使关闭 `randomize_without_replacement=False`，Python 新建含 `SoundNodeRandom` 的 `SoundCue` 在未走磁盘 `PostLoad()` 的同会话中进 PIE 仍会越界崩溃**，新建落盘后必须重载/重启编辑器完成 `PostLoad()` 再进 PIE；② `AudioEQEffect` 字段未暴露给 Python，且对 MetaSound 闷削不可靠，动态低通请改用 `SubmixEffectFilterPreset` + `SetSubmixEffectChainOverride` |
| 自动化 PIE 调用 `StartRecordingOutput` 录出纯 `-120 dBFS` 静音（日志报 `LogAudioMixer: The recorded output is silent ... au.DisableAppVolume`） | UE 编辑器窗口非激活时实时音频设备会因失焦乘子将主输出静音；在录波封装 `UFUNCTION` 中录前保存并置 `au.DisableAppVolume = 1`，录后及 `EndPlay` 自动还原原值 |
| `AudioVolume` 配置了 `ExteriorVolume` / `ExteriorLPF` 却对 `AmbientSound` 完全无效 | ① 核查 `AmbientSound` 的 `UAudioComponent.allow_spatialization` 必须为 `True`（2D 声源绕过 `AmbientZone`）且 `SC_Ambient.apply_ambient_volumes=True`；② 室内屋顶下做 PIE 验证时 `set_player_transform` 须传 `snap_to_ground=false` + 显式室内 Z，避免射线吸附到屋顶上方 |
| `MainSubmix` 已挂 `LIM_MasterBrickwall` 限幅器，主输出 WAV 仍出现 `0.00 dBFS` 削波；或改 `USoundWave::Volume` 后 MetaSound 枪声响度无变化 | ① **排查 `FDynamicsProcessor` LookAhead-Release 过冲（UE 5.9 实测）**：UE `FDynamicsProcessor` 无 Peak-Hold 阶段，`bAnalogMode=False`（`DigitalTimeConstant=4.605`）下若设 `LookAhead=5 ms`、`Release=45 ms`，5 ms 预读窗内包络会提前释放 `+4.44 dB` 导致单发/近距命中冲顶削波；应改为 `LookAhead=0.8 ms`、`Attack=0.8 ms`、`Release=260 ms`（过冲 `<= +0.12 dB`）+ `Threshold=-1.5 dB` + `OutputGain=-1.0 dB`；② `SoundClass.default2d_reverb_send_amount`（注意 Python 拼写无下划线）将湿声送往引擎默认 `MasterReverbSubmix`，在 `MainSubmix` 限幅后叠加至根总线，需收敛在 `0.20–0.28`；③ MetaSound `Wave Player` 忽略 `USoundWave::Volume`，须调 MetaSound 内部增益或调用侧 `VolumeMultiplier`；④ 自动化失焦低帧率 PIE 测连发枪械时，把 `StartFire`+`StopFire` 合并到同一次 `pie_scene_edit` 防止单帧叠发 |
| `unreal_mcp` 调 `MetaSoundToolset.MetaSoundAuthoringToolset.*` 报 `Tool not found`，或 `ue_ins.get_unreal_output_logs` 传 `A\|B` 返回 0 条 | ① `MetaSoundAuthoringToolset` 存在与 `LiveCodingToolset` 相同的 UE 5.9 路由缺口，改用 `ue_ed.execute_unreal_python`（`MetaSoundEditorSubsystem`，注意其创建临时 Builder 不可在只读工具里运行）；② `get_unreal_output_logs` 的 `substring_filter` 是纯字面子串而非正则，多关键字须拆开单查 |
| UE 5.9 C++ `UDataAsset` 及其配置 `USTRUCT` 字段在 Details 面板灰显，或 Python 报 `cannot be edited on instances` | `UDataAsset` 资产本身是实例而非蓝图 CDO；将字段标为 `EditDefaultsOnly` 会禁止实例编辑，必须使用 `UPROPERTY(EditAnywhere, BlueprintReadOnly)` |
| UE 5.9 Python `spawn_actor_from_class(AudioVolume)` 生成空体积（`extent=0`），或世界空间 `OpacityMask`（如瞄具 `M_Scope`）在移动/举枪时边缘切边、角色稳像与第一人称相机出现剧烈俯仰抖动 | ① `AudioVolume` 须通过 `EditorActorSubsystem.rebuild_brush(av, existingCubeBuilder, BrushBSPRebuild.IMMEDIATE)` 拷贝生成有效 BSP 盒子再缩放；② 并行骨骼动画在 `FinalizeBoneTransform()` 落盘后才更新本帧骨骼，`AScopeAttachment` 材质参数刷新可挂 `RegisterOnBoneTransformsFinalizedDelegate` + `TG_PostUpdateWork`，**但 `SpringArm` 与 `FirstPersonCamera` 严禁放进 `TG_PostUpdateWork`**——因 `APlayerCameraManager::UpdateCamera()` 在 `TG_PostPhysics` 收尾读取相机，滞后到 `TG_PostUpdateWork` 会叠加陈旧 `RelativeSocketRotation` 与当帧骨骼旋转差值，再配合 `AnimInstance` 调用 `GetBaseAimRotation()`（回读 `PlayerCameraManager` 渲染角）形成剧烈闭环正反馈震荡（实测静止 `±6°`、抬头 `±31°`）；正确做法：`SpringArm` 设 `SetUsingAbsoluteRotation(true)`（仅继承 Socket 位置、不继承骨骼旋转）+ `TG_PostPhysics` + 在 `Tick`/`HandleMeshBoneTransformsFinalized`/`CalcCamera` 权威同步 `GetControlRotation()`，本地角色 `AnimInstance` 直接读 `GetControlRotation().Pitch`（无 Controller 时再回退 `GetBaseAimRotation()`），稳像基准待 `BeginPlay` 后姿态稳定再采样 `pelvis` 防第 0 帧 A-Pose 误偏移 |
| UE 5.9 调 `AssetToolset.Delete` 删除包含 `.umap` 的目录时编辑器直接崩溃（`LogObjectTools: Deleting 1 worlds` → `EXCEPTION_ACCESS_VIOLATION`） | 删含 `.umap` 的关卡目录前先确保所有引用资产已解耦、编译并落盘，且 `GetReferencers` 核实为 `0`；随后关闭编辑器再离线删除磁盘上的 `.umap` 及所属废弃目录，避免在线触发 `ObjectTools` 删 World 崩溃 |
| `BlueprintDslToolset.Edit` 在含枚举 `select` 节点的图上拒收自己 `Read` 输出的 `(select bool ... :!type "ESlateVisibility Enum")`（报 `[type-meta-not-applicable]`） | 需替换此类图内的函数调用或类引用时，跳过 DSL `Edit`，改用 `BlueprintToolset.RetargetNodeClass`（或在确认安全的前提下用节点级 `FindNodes`/`CreateNode`/`ConnectPins`/`DeleteNode` 精准改写） |
| UE 5.9 Python 创建并写入 `InputMappingContext.mappings` 后保存，但 PIE 运行时 Enhanced Input 读不到映射（`default_key_mappings` 仍为空 `(Mappings=)`） | UE 5.9 的 `UInputMappingContext` 运行时主存储已迁至 `default_key_mappings`（`FInputMappingContextMappingData`）；Python 写映射时必须同时构造 `unreal.InputMappingContextMappingData()` 并写入 `default_key_mappings.mappings`，落盘后用 `ue_ed.get_input_mapping_context_keys` 复验 |
| 切换过不同 UE 工程后，`ue_ins.get_unreal_output_logs` 仍返回旧工程日志且 `total_matches=0`（响应头显示 `log_source=editor-cached` 指向前一个工程的 `.log`） | 每次排查日志务必先核对响应末尾的 `Log file:` 绝对路径是否匹配当前工程；若指向旧工程，直接读取 `<当前工程>\Saved\Logs\<ProjectName>.log` 或改用 UE 5.9 原生 `Engine.LogSubsystem.GetLogEntries` |
| `BlueprintDslToolset.Edit` 在同一蓝图连读多个 Scope 后报 `stale-revision`；或在多页 EventGraph / 共享节点图上报 `already implemented in graph` / `[entry-shares-nodes]` | ① 单资产 DSL 会话仅保留最后一次 `Read` 的 Scope，务必对同一 Scope 完成 `Read → Edit` 后再读下一个 Scope；② 多页 EventGraph 定向到具体折叠图或单事件 Scope；若单页 EventGraph 报 `[entry-shares-nodes]`，直接去掉入口后缀以 `scope="EventGraph"` 整图读写 |
| 跨 Scope 迁移蓝图事件签名以绑定 C++ `const T&` 多播委托时陷入双向回滚（`Create Event Signature Error`），或 `const FText&` 自定义事件报 `Warning: No value will be returned by reference` | ① 事件与 `BindEvent` 分处不同 Scope 时按 3 步执行：**先在调用侧解绑旧委托 → 再将事件引脚改为 `(by ref)` → 最后重新绑定 C++ 委托**，并用 `(|CreateDelegate :!event ...)` 替代 `(delegate ...)`；② 面向 `const FText&` 委托若不想出现非 const 引用警告，改用 `AddFunctionGraph` + `AddFunctionParam(..., options={"bPassByReference": True, "bIsConst": True})` 生成零警告函数作为绑定目标 |
| `BlueprintDslToolset.Write` 无法改写 Macro 隧道输入引脚类型（`SetFunctionParamType` 也拒收 Macro）；或改折叠图触发重建时非 `InstanceEditable` 私有蓝图变量报 `"X" is not accessible to Blueprints` | ① 改 Macro 隧道输入引脚类型走 `ue_ed.delete_pin_from_tunnel` → `ue_ed.link_pin_to_tunnel`（自动拷贝目标节点 C++ 类型）→ `connect_blueprint_nodes` 并全量重编调用方；② 编辑含未开放 `InstanceEditable` 变量的图时避免触发 `entryFallbacks > 0` 重建，优先复用图内既有 `(bind _var ...)` 或做最小原地补丁 |
| `BlueprintDslToolset.FindNodeReferences("GetGameInstanceSubsystem")` 找不到自定义 C++ `UGameInstanceSubsystem`；或 `ue_ins.execute_unreal_python_readonly` 调 `k2_gather_subobject_data_for_blueprint` 触发只读回滚 | ① 在自定义 `UGameInstanceSubsystem` 上暴露 `UFUNCTION(BlueprintPure, meta=(WorldContext="WorldContextObject")) static UMySubsystem* GetMySubsystem(const UObject* WorldContextObject);` 静态入口供 DSL 直接调用；② 只读查蓝图组件属性避开 `SubobjectDataSubsystem.k2_gather_subobject_data_for_blueprint`（会改动瞬态 `EditorDataStorageCompatibility_0`），改用 `ObjectToolset.GetProperties` 或 `ue_ed.get_blueprint_component_properties` |
| `WidgetFinder.Query` 查不到控件或 `execute_python` 报 `KeyError: 'matches'` | `WidgetFinder.Query` 使用统一前缀语法（如 `and(type(SButton), visible(true))`、`text(*Keyword*)`），返回字段为 `results` 而非 `matches`（`PythonScriptingTools` 对未声明字段连 `.get()` 也会抛 `KeyError`）；如浮动 PIE 窗口 `ui_perform` 丢 `up` 事件且需快速验证按钮回调，可结合 `unreal.WidgetLibrary.get_all_widgets_of_class` 触发 `on_clicked.broadcast()` 再用 `run_verification_sequence` 做真机输入验收 |
| `WidgetBlueprint` 删完图节点与成员变量后，AssetRegistry 仍残留对旧 Actor 蓝图的硬依赖且 HUD 文本不刷新 | 旧控件上残留的 UMG 属性路径绑定（`WidgetBlueprint->Bindings`）不会在图节点查询中出现；用 `WidgetStaticAnalysisToolset.GetWidgetConnectionMap` + `TraceWidgetPropertyOverrides` 核查 `LegacyPropertyBinding`（`legacy property binding via None`），再经 `UMGEditor.WidgetBlueprintEditorSubsystem` 快照控件与 Slot 属性 → `RemoveWidget` 清除旧绑定 → `CreateAndAddWidget` + `ToggleWidgetAsVariable(True)` 原位重建，并改用 C++ `GameStateBase` 多播委托事件驱动更新 |
| `BlueprintToolset.AddFunctionGraph` 报 `inherited event-shape function`，或 `save_asset()` 后同脚本调 `AssetRegistry.get_dependencies` 仍返回旧依赖 | ① C++ 无返回值 `BlueprintNativeEvent` 属于 event-shape，须改用 `BlueprintToolset.AddEvent` + `BlueprintDslToolset.Write(scope="EventGraph/self.<Name>")`；② `save_asset()` 后须先调 `ar.scan_modified_asset_files([pkg_path])` 并以位置参数构造 `AssetRegistryDependencyOptions(False, True, False, False, False)` 才反映最新硬依赖 |
| 启用多线程动画后 `AnimBlueprint` 编译 `0` 警告但仍存在未命中 Fast Path 的蓝图 VM 开销 | `AnimBlueprint.warn_about_blueprint_usage` 默认 `False` 会隐藏 Fast Path 警告；审计脚本须临时置 `True` 复编排查。对 `ModifyBone` 用 `Conv_BoolToDouble(bFlag)` / `SelectFloat(1,0,bFlag)` 驱动 `Alpha` 的节点，直接改用原生 `:AlphaInputType Bool :bAlphaBoolEnabled (self.bFlag)` + `AlphaBoolBlend(BlendInTime=0.0, BlendOutTime=0.0)` 即可在零延迟差异下全走 Fast Path |
| Windows 上 `git ls-remote` / `git push` 连接 Azure DevOps（GitHub 联邦账号登录）时，GCM 弹出样式错乱、显示 `{{ message }}` 且无法登录的旧版弹窗 | GCM 默认使用 OS Broker / 旧版内置 WebView，无法正常渲染现代 GitHub 联邦登录页；执行 `git config --global credential.msauthUseBroker false` 与 `git config --global credential.msauthFlow system`（注意值为 `system` 而非 `browser`），切换系统默认浏览器完成 OAuth 授权即可秒通 |
| 推送 UE 大体积单文件（如 `277 MB` `*_BuiltData.uasset`、`314 MB` `.mp4`）至 Azure DevOps Git LFS 时，其余数千文件成功但超大单文件报 `HTTP 413` | Azure DevOps 网关在默认 HTTP/2 下对超大 LFS `PUT` 请求易触发 `HTTP 413`；在仓库内配置 `git config --local http.version HTTP/1.1` 后重推即可只补传失败的超大对象并 100% 通过 |
| UE 5.9 Python 读写 `AnimMontage.get_editor_property("notifies")` 报 protected 错误，或用 `AssetImportTask(replace_existing=True)` 重导裁剪 WAV 后丢光 `SoundWave` 属性 | ① 读写蒙太奇通知统一改用 `unreal.AnimationLibrary.get_animation_notify_events` / `remove_animation_notify_events_by_name` / `add_animation_notify_*`；② `AssetImportTask` 覆盖重导 `.wav` 会重置 `USoundWave` 元数据，重导前务必快照并在重导后立即恢复 `sound_class_object`/`volume`/`pitch`/`attenuation_settings`/`looping`/`sound_submix_object`/`concurrency_set`/`loading_behavior` 再落盘 |
| `AnimNotify` 脚步声起步延迟/停步减速阶段抛出幽灵步、倒放斜退动画声画反相，或 Python 修改 `BlendSpace` 采样后网格未重建 | ① 拆分 `Idle` 与 `Walk` 为独立状态机状态并给 `BlendSpacePlayer` 设置归一化 `StartPosition`（`[0..1]` 而非秒数），消除待机相位空转导致的起步随机盲区；② BlendSpace 轴 `InterpolationTime` 收紧至 `0.06–0.08 s`（`BSIT_ExponentialDecay`, `bSnapToGrid=False`），冲刺 BlendSpace `(0,0)` 用 `Idle` 并校准 `rate_scale` 匹配有效循环时长（防混合期时间缩放倍速冲刺），状态机 `Sprint ↔ Idle/Walk` 过渡收至 `0.12–0.18 s`；③ C++ 脚步回调增加主动移动意图门控（`CurrentMoveInput.SizeSquared() > 0.01f \|\| GetCurrentAcceleration().SizeSquared2D() > 100.0f`）杜绝惯性滑行幽灵步；④ `rate_scale < 0` 倒放序列须按倒序时间扫描脚掌落地帧打 Notify；⑤ UE 5.9 Python 改 BlendSpace 统一走 `bs.get_controller()`（`open_bracket` / `add_sample` / `replace_sample_animation` / `update_sample` / `set_axis_parameter` / `close_bracket`）自动重建三角剖分 |
| 第一人称换弹/机械 Foley 日志显示 `SyncedFoleyBegin` 正常，但 PIE 实机录波却 `-35 ~ -42 dBFS` 闷糊失声，或全自动打空弹匣后换弹/装弹夹完全无声；或延迟起点换弹被砍前段、ADS 退镜单帧重播、蒙太奇 `animEndTime` 截断无法用 Python 改写 | ① **闷糊失声**：本地 1P Foley 挂在 `FirstPersonMesh`/`SwaySocket` 上走 `SpawnSoundAttached` 时，若遇掉帧弹簧偏移或靠近室内外 `AudioVolume` 门洞，会被误判为 `Exterior` 触发 `ExteriorLPF (250 Hz)` 与 `ExteriorVolume` 衰减；本地玩家一律改用非空间化 2D 立体声 `SpawnSound2D` 并设 `SC_WeaponFoley.bApplyAmbientVolumes = false`（仅远端/AI 走 3D `SpawnSoundAttached`）；② **全自动清匣后换弹完全失声（Voice Stealing）**：缺少 `USoundConcurrency` 时，30 发连发 + 弹着点 + 过长 Hitmarker 会瞬间堆满 64 声道，将默认 `Priority=1.0` 且 `VirtualizationMode=RESTART` 的非循环换弹 Foley 抢占并直接销毁；须给 Fire/Impact/Hitmarker 挂 `STOP_OLDEST` `USoundConcurrency`，把 Foley `SoundWave` 批量升级为 `Priority>=50` + `PLAY_WHEN_SILENT`，并在本地 `UAudioComponent` 上设 `Priority=100`；③ **延迟通知砍前段**：反射匹配蒙太奇内对应 `FAnimNotifyEvent::GetTriggerTime()` 算 `(MontagePos - NotifyT0)`（`<=35ms` 归零）；④ **ADS 切镜断音/退镜重播**：`EndSyncedWeaponFoley` 加 `40–80 ms` 延迟停播定时器，且全新重播判定强制要求 `IsValid(ActiveMontage)`；⑤ **解裁截断蒙太奇**：UE 5.9 Python 下 `AnimSegment.anim_end_time` 只读，须走 `EditorToolset.ObjectToolset.SetProperties` 写 `slotAnimTracks[0].animTrack.animSegments[0].animEndTime`，再调 C++ 编辑器辅助函数执行 `CalculateSequenceLength()` → `SetCompositeLength()` → `UpdateLinkableElements()` → `RefreshCacheData()` 并落盘 |
| UE 5.9 Python 找不到 `WidgetBlueprintLibrary` / `SoundConcurrencyFactoryNew`，或在 Aura `execute_unreal_python` 中注册 `register_slate_post_tick_callback` 闭包报 `NameError` 并刷屏日志 | ① UE 5.9 Python 对应类名为 `unreal.WidgetLibrary` 与 `unreal.SoundConcurrencyFactory()`；② `ue_ed.execute_unreal_python` 在受限局部命名空间执行脚本（且可能触发重复执行），注册的 `register_slate_post_tick_callback` 异步回调无法通过普通词法闭包读取顶层局部变量；PIE 定时多步动作应优先使用 `ue_ed.run_verification_sequence` + `wait_pie_seconds`，确需回调时必须用默认参数绑定状态并在同逻辑中显式 `unregister_slate_post_tick_callback` |
| 修改并编译 `BlueprintMacroLibrary`（如修复缺字字符/宏逻辑）后，PIE 运行时仍命中旧宏字面量 | 蓝图宏在编译期直接内联展开进调用方字节码，仅保存宏库不会刷新调用方；修改宏库后须用 `AssetRegistry.get_referencers(macro_pkg, opts)` 批量重编并保存全部引用蓝图，并排查工程是否同时存在多套（如 Gameplay 与 UI 分置的）同名宏库 |
| 为切断循环硬依赖清空旧蓝图 `TSubclassOf` 属性后，本资产编译 0 报错但其他 UI/预览蓝图报 `Accessed None trying to read Class from property` | 外部蓝图常通过 `K2Node_GetClassDefaults` 读取旧类属性，单资产编译不会暴露空读风险；清空旧属性前须全量排查父蓝图 `get_referencers` 中的 `GetClassDefaults` 读点，并在 C++ 基类提供 `static UFUNCTION(BlueprintPure)` 解析函数（从 CDO 的 `DataAsset` 软类引用解析目标类）统一替代 |
| 复杂 UMG HUD 的 `LegacyPropertyBinding` 在 Python 中受保护不可删（重建控件易丢动画），或 `ue_ed.ui_perform` 点击嵌套 `UUserWidget` 内按钮时误点根控件中心 | ① 迁移既有复杂 HUD 为事件驱动时，可在 C++ `UUserWidget` 父类 `NativeConstruct()` 中通过 `WidgetTree->FindWidget(...)` 获取目标控件，直接调用 `TextDelegate.Unbind()` / `VisibilityDelegate.Unbind()` / `BrushDelegate.Unbind()` + `SynchronizeProperties()` 零侵入卸载逐帧 Slate 回调并改由 C++ 委托刷新；② `ue_ed.ui_perform` 的 `by="name"` 仅搜根控件树，嵌套 `UserWidget` 按钮优先用 UE 5.9 `WidgetFinder.Query` + `WidgetExecutor.Click` |
| `ue_ed.compile_blueprint` 编译 0 错但返回 `save_skipped_not_dirty: true`，`AssetRegistry.get_referencers` 仍列出已删除变量/节点的旧硬依赖 | `ue_ed` 图编辑工具（`remove_blueprint_nodes` / `delete_variable` / `connect_blueprint_nodes`）会在编译前自动保存一次包，导致随后 `compile_blueprint` 仅在内存中重编而跳过落盘，磁盘仍残留编译前字节码与 Import Table 引用；依赖清理或循环解耦后务必用 Python 强制落盘 `unreal.EditorAssetLibrary.save_asset(pkg, only_if_is_dirty=False)` 再调 `ar.scan_paths_synchronous([root], force_rescan=True)` 复查引用 |
| 调用 `ue_ed.replace_variable_reference` 将组件/变量重绑定为新成员后，编译报 `In use pin <OldName> no longer exists on node Get` | `replace_variable_reference` 仅更新 `K2Node_VariableGet` 的 `VariableReference` 而不会重命名或重连既有输出引脚；批量迁移组件或成员变量引用时，直接移除旧 `K2Node_VariableGet`、用 `add_blueprint_node_to_strand` 新建目标 `K2Node_VariableGet` 并重新 `connect_blueprint_nodes` |
| 用 `ue_ed.add_blueprint_node_to_strand` / `edit_custom_event_inputs` 创建 Custom Event 绑定 C++ `const FHitResult&` 多播委托时始终报 `Delegate is not compatible with Delegate (by ref)` | `ue_ed` 建事件接口暂不支持创建 `by ref` 引脚且 UE Python 无法直接改 `EdGraph.Nodes` 引脚标志；若面向通用蓝图道具/监听者暴露 C++ 多播委托，优先提供值/指针参数重载（如 `(AActor* HitActor, FVector ImpactPoint, int32 Damage)`）以彻底绕开 `by ref` 签名兼容问题 |
| `BlueprintDslToolset.Write`/`Edit` 改完蓝图并清光可见节点后，AssetRegistry 仍残留已删蓝图类的硬依赖（甚至循环 SCC 不消），或 `K2Node_Composite` 移除参数后仍锁住旧类 | ① DSL 替换节点后可能把旧 `UEdGraphNode` 遗留在资产包内（不在 `UEdGraph::Nodes` 中，`FindNodes` 不可见但 `SavePackage` 仍序列化其 Import）；用 `AssetExportTask` 导出 T3D，将不在活跃 `FindNodes` 中的幽灵 `K2Node_*` 子对象执行 `obj.rename(outer=unreal.find_package("/Engine/Transient"))`（UE 5.9 Python 无 `get_transient_package()`）+ `collect_garbage()` 后重编落盘；② 移除折叠图参数会在 `K2Node_Composite`/`K2Node_Tunnel` 残留旧 `UserDefinedPin`，需将小型折叠图内联回父图并把废弃 `K2Node_Composite` 移入 Transient 后重编落盘 |
| `BlueprintDslToolset` 遇同蓝图多 Macro 同名折叠图报 `[duplicate-document]`、Macro 名含 `/` 报 `[unsupported-graph]`、Macro 内调用事件分发器被拒、或 `IsValid` / 新事件绑定异常 | ① 先用 `BlueprintToolset.RemoveFunctionGraph` 合并/删除重复 Macro 再用 DSL；② 含 `/` 的 Macro 图跳过 DSL 改走 `BlueprintToolset` 节点级工具；③ `K2Node_CallDelegate` 禁止直接放入 Macro，应在 `EventGraph` 建 1 行辅助 Custom Event 供 Macro 调用；④ `StandardMacros.IsValid` 若后续仍有共享执行流，必须显式写出 `(:`Is Not Valid` _)` 防后续语句被吞入 `Is Valid` 分支；⑤ `AddEventDispatcher` 或新建 Custom Event 须先写回/编译落盘，再在下一调用中绑定 `(|CreateDelegate :!event ...)` |
| 批量搬迁大型 Content 目录或重命名 C++ 模块后，已加载的互引资产（`SkeletalMesh`/`Skeleton`/`PhysicsAsset`/`Material`）在旧路径残留脏副本报 `Illegal reference to private object`，或 `UserDefinedStruct` 默认值 / `.umap` 仍残存旧路径 | ① 批量移动优先按子目录调用 `AssetTools.rename_assets` + `FixUpRedirectors(bDeleteRedirectors=True)`；遇旧路径残留脏副本先做闭环断言（新路径已存在、外部引用数为 `0`、新目录无反向旧依赖），全部通过后调 `EditorAssetSubsystem.delete_directory(old_root)` + `collect_garbage()` 清除；② `FixUpRedirectors` 不会刷新 `UserDefinedStruct` 磁盘 `EditorData` 中的旧路径默认串，且写入同值会被短路，须经 `UserDefinedStructToolset.SetVariableDefaultValue` 先切 `"()"` 再写回解析后的新值并 `save_loaded_asset(..., only_if_is_dirty=False)`；③ C++ 模块改名配合 `[CoreRedirects]` `+PackageRedirects` 后，`save_current_level()` 会跳过未脏 `.umap`，须对全部关卡执行 `EditorLoadingAndSavingUtils.save_packages([world.get_outer()], only_dirty=False)` 落盘后再移除临时重定向 |
| 并发调多条 `unreal_mcp` 写工具报 `Unreal Editor is running a slow task`，或 `execute_python` / `BlueprintToolset` / `ObjectToolset` 传参报字段不识别 | ① 批量读写统一收敛到单次 `PythonScriptingTools.execute_python` 内串行 `await call_tool(...)` 并穿插 `await asyncio.sleep(0)`；② 常用精确入参：`execute_python` 为 `script: {"content": "...", "language": "Python"}`（非裸字符串或 `CodeBlock`），`BlueprintToolset.ConnectPins` 为 `outputPin`/`inputPin`，`CreateNode` 必传 `pos={"x": ..., "y": ...}`，`ObjectToolset.ListProperties`/`GetProperties`/`SetProperties` 主体键为 `instance`（非 `object`） |
| 同一轮并行调用多条 Aura MCP（`ue_ins` 或 `ue_ed`），或外网/代理异常时触发 `Error validating subscription access: Cannot connect to host app.tryaura.dev:443 ssl:default` | ① 经本地代理并发访问 `app.tryaura.dev:443` 校验订阅时易触发 TLS 握手竞争/连接中断：**每轮只发 1 条 Aura MCP 调用**（可与原生 `read_file`/`run_command` 自由并行），偶发瞬断重试一次常可恢复；② 若 `app.tryaura.dev` 持续不可达，**立即无缝切换 100% 本地离线回退链**：资产/蓝图/Python 读写与全量编译全走 UE 5.9 原生 `unreal_mcp`（`PythonScriptingTools` + `BlueprintDslToolset` + `BlueprintToolset`），C++ 全量编译走本机 `Build.bat <Target> Win64 Development -Project="<uproject>" -WaitMutex`（先保存脏包并优雅关闭 `UnrealEditor.exe`），多关卡 PIE 回归走 UE 5.9 原生 `LevelToolset.LoadLevel` + `EditorAppToolset.StartPIE/StopPIE` + `InputToolset.ApplyInput` + `SceneCaptureToolset.CaptureGameViewport` + `Engine.LogSubsystem.GetLogEntries` |
| `ue_ins.execute_unreal_python_readonly` 拒收含 `getattr`/`vars`（连字符串字面量也拦）或在蓝图 CDO 上调 `get_components_by_class`，或 UE 5.9 Python 实机脚本报 `is_hidden`/`get_component_scale`/`object_path_string`/`persistent_level`/`elem_box` 属性缺失 | ① 只读查蓝图 SCS 组件统一改用 `ue_ins.get_asset_meta(parts=["Components"])` 或 `ue_ed.get_blueprint_component_properties`，`get_components_by_class` 仅用于存活世界/PIE Actor，并避开 `getattr`/`setattr`/`vars`/`globals` 词法命中；② UE 5.9 Python 实测正确写法：Actor 显隐用 `bool(a.get_editor_property('hidden'))`、组件世界缩放用 `comp.get_world_transform().scale3d`、`AssetData` 路径用 `str(ad.package_name)` / `ad.to_soft_object_path()`、`KConvexElem` 顶点数用 `str(elem.export_text())`、关卡蓝图直接用 `unreal.find_object(None, f'{map_pkg}.{short}:PersistentLevel.{short}')` |
| `BlueprintDslToolset.Write(scope="EventGraph")` 用 `(event Foo :!delete)` 删除事件时报 `no (event) named '...' to delete; nothing changed`（但 `Read(EventGraph)` 明明显示了该事件） | 折叠图（`K2Node_Composite`）内部的事件会被 `Read(EventGraph)` 内联展开，但 `Write` 的 `:!delete` 仅匹配直接挂在 `EventGraph` 根层的事件节点；用 `BlueprintToolset.ListGraphs` + `GetNodeInfos` 定位包含该事件的 `K2Node_Composite`（确认其无外部隧道连线后）直接 `DeleteNode` 即可连同内联事件与残留硬依赖一并清除 |
| UE 5.9 Python 写 `ActorTickFunction.start_with_tick_enabled = False` 报 `AttributeError`，或调用返回 `bool` 且带单一 `T& OutParam` 的 C++ `UFUNCTION` 报 `TypeError: cannot unpack non-iterable ... object` | ① 结构体字段须用 `tick.set_editor_property('start_with_tick_enabled', False)` 再写回 `cdo.set_editor_property('primary_actor_tick', tick)`；② UE Python 会将「返回 `bool` + 单一输出引用参数」的 `UFUNCTION` 优化为直接返回 `OutVal \| None` 而非 `(bool, OutVal)` 二元组，直接判 `val is not None` 即可 |
| `BlueprintDslToolset.Edit` 在包含 SCS `SceneComponent` Getter（如 `self.Muzzle Socket`、`self.Optic Component`）的作用域上报 `[node-create-failed] "self.<Comp>" is not accessible to Blueprints`（尽管 `Read` 原样输出了它） | 当 `Edit` 触发入口局部/全量重建时，部分未开放蓝图编辑可见性的 SCS 组件 Getter 无法被 DSL 重新创建；改用 `BlueprintToolset` 节点级原地工具（`FindNodes` → `GetNodeInfos` → `CreateNode` → `DisconnectPins` / `ConnectPins` → `SetPinValue` → `DeleteNode`），改完再 `CompileBlueprint` 并用 DSL `Read` 回读确认 |
| 在 Windows PowerShell 后台守护命令（`IsDaemon: true`）中直接执行 `& "UnrealEditor.exe" ...` 后命令立即以退出码 0 结束且刚启动的编辑器瞬间被杀 | `UnrealEditor.exe` 属 Windows GUI 子系统程序，直接调用会立即返回导致任务 Job Object 关闭并连带终止子进程；在守护命令中务必改用 `Start-Process -Wait -FilePath "...\UnrealEditor.exe" -ArgumentList ...` 保持任务存活直至编辑器主动退出 |
| UE 5.9 自动化 PIE 遇到：`obj.is_foo()` 报 `TypeError: 'bool' object is not callable`、`StartViewportRecording` 报 `PIE game viewport is not shown in any window`，或 C++ 切 `au.DisableAppVolume` 后录波仍为 `-120 dBFS` 静音 | ① 同时存在 `UPROPERTY bool bIsFoo` 与 `UFUNCTION bool IsFoo()` 时，Python 反射优先绑定为布尔属性 `.is_foo`（`callable(v)` 判别或直接读属性）；`SceneComponent` 世界坐标用 `get_world_location()`，PIE 动态生成 Bot 用 `unreal.AIHelperLibrary.spawn_ai_from_class(...)`；② 默认 `PlayMode_InViewPort` 在编辑器标签页未置前时会拒绝录屏，调 `EditorAppToolset.StartPIE` 传入 `options={"playMode": "PlayMode_InEditorFloating"}` 即可弹出独立可见视口稳定录屏；③ 若之前控制台命令以 `ECVF_SetByConsole` 改过 `au.DisableAppVolume`，C++ 录波辅助须用 `ECVF_SetByConsole`（高于 `ECVF_SetByCode`）置 `1` 才能覆盖生效 |

---

## 6. 实践改进上报与 Skill / 工具持续迭代闭环

每次完成 UE 任务后，先做一次 10 秒快速复盘：若遇到真实阻塞、工具异常、文档偏差或值得固化的新经验，**按下方模板在回复末尾单列 `## Skill 与工具流程改进建议`**（与同会话其他自定义 Skill 合并输出）；本次顺畅无问题则不输出该小节。

### 七类高价值观察维度与改进落点映射

| 观察维度 | 典型信号 | 建议改进落点 |
| :--- | :--- | :--- |
| **1. 工具稳定性与功能缺陷** | 超时、返回空结果、工具报错但实际改了资产、或某刚需能力两套 MCP 都缺 | 提给工具/插件侧修复，或先在 `mcp-best-practices.md` 记入兜底路径 |
| **2. Schema / 路径 / 参数偏差** | 实际必填参数或返回值与手册/工具描述不一致（如参数名大小写、软路径 vs 包路径要求） | 更新 `ue5.9-mcp-toolsets.md` 或 `aura-mcp-tools.md` 的精确参数提示 |
| **3. 双 MCP 选型与跨通道坑** | 原首选工具不顺手、另一套明显更稳，或两套交叉操作出现脏缓存/锁死 | 修订 `mcp-best-practices.md` 第 1 节决策矩阵或第 2 节跨通道铁律 |
| **4. 流程绕路与 Token 浪费** | 某高频任务重复试错多轮、单次读出数据过大、或可用 `PythonScriptingTools` / `run_verification_sequence` 合并 | 沉淀为 `mcp-best-practices.md` 第 4 节的新 Playbook 或优化 `SKILL.md` 步骤 |
| **5. UE 5.9 / Graph DSL 新坑点** | DSL 某节点语法报错、5.9 新增限制、或引擎内置 `AgentSkillToolset` 新出了更好用的官方技能 | 补充到 `SKILL.md` 第 3 节守则或 `ue5.9-mcp-toolsets.md` |
| **6. 跨 Skill / 跨插件知识沉淀与冲突** | 实测发现架构/BP 迁 C++/C++ 规范坑点仅留在工具文档，或两插件规则口径不一致 | 同步提议更新 `ue5-architecture` / `ue5-epic-cpp-standard` 及对应 `rules/AGENTS.md` |
| **7. 零额度 / 权限边界异常** | 发现某未隐藏工具触发云端调用/扣费警告，或新版本 Aura 新增了需屏蔽的 `*_agent` | 更新 `mcp_config.json` 的 `AURA_MCP_HIDDEN_TOOLS` 与 `rules/AGENTS.md` |

### 标准上报模板（精简、可直接驱动迭代）

```markdown
## Skill 与工具流程改进建议

1. **[类型：工具缺陷 / Schema偏差 / 流程绕路 / Skill缺口 / 新坑点 / 跨Skill协同 / 额度边界] 一句话标题**
   - **涉及对象**：`<MCP服务名 / 工具名>` 或 `<Skill/参考手册路径#小节>`
   - **实测现象**：<简述触发条件、实际报错或绕路过程；未验证的推测明确标注>
   - **改进建议**：<具体改哪份文件怎么改，或工具端建议补什么能力>（如需直接落地请告诉我）
```

> **持续迭代闭环执行边界**：
> - **已实测确认的新坑点、参数/Schema 偏差与文档缺口**：默认**无需先确认**，直接执行「备份原文件 → 精准落地并做静态校验 → 同步并推送本机 Git 仓库（公开仓库注意脱敏）→ 回复末尾汇报落地与 Commit → 下次实战复验」；
> - **规则大改、结构性重构或修改插件脚本/MCP 工具源码**：先按模板上报待用户确认，未经同意不擅自改动；若需面向 Aura 开发者提交英文 Issue 报告，按 `aura-app-workflow` 约定归档。
