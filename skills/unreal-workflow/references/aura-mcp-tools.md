# Aura 本地 MCP 工具速查手册（`ue_ins` + `ue_ed`）

> 对应本插件经 `scripts/mcp-schema-proxy.mjs` 规范化透传接入的两个 Aura 1.4.4 本地 Stdio MCP 服务：
> - `antigravity-aura_ue_ins`（上游 `unreal_inspector.py`，**53/53 全量可调用**，0 个 `parameters: null`）
> - `antigravity-aura_ue_ed`（上游 `unreal_editor.py`，**107/107 全量可调用**，已放行云端 Autopilot `verification_agent`，并屏蔽其余开发/生成类云端扣费工具 + 37 个离线不可用的 `"route": "epic"` 代理存根）
>
> 除按需用于长链路 PIE 验收的 `ue_ed.verification_agent`（云端 Autopilot）外，其余开发与本地 PIE 工具均在 `mcp_config.json` 中通过 `AURA_MCP_HIDDEN_TOOLS` 保持零 Aura 额度消耗；且因通过轻量代理做了 64 字符命名预算适配与 `$defs`/`$ref`/`default: null` Schema 规范化，所有活跃工具均可直接调用。
> 首次调用某工具前先读取 `~/.gemini/antigravity/mcp/antigravity-aura_<ue_ins|ue_ed>/<tool>.json` 确认精确参数，再用 `call_mcp_tool` 执行。

---

## 1. 代理短别名对照表（仅 9 个超长名自动缩短，其余 151 个均保持 Aura 原名）

Antigravity 对插件 MCP 工具名存在 `len("mcp_<plugin>_<server>_<tool>") <= 64` 限制。`scripts/mcp-schema-proxy.mjs` 在 `tools/list` 时仅对超长名生成可读别名，在 `tools/call` 时自动还原原名透传给 Aura，**不修改任何 Aura 源码**：

| MCP 服务 | Antigravity 中调用的别名 | 上游 Aura 原始工具名 |
| :--- | :--- | :--- |
| `antigravity-aura_ue_ins` | `py_info_ActorComponentsAndSubobjects` | `import_ActorComponentsAndSubobjects_understanding` |
| `antigravity-aura_ue_ins` | `py_info_AssetType_Blueprint` | `import_AssetType_Blueprint_understanding` |
| `antigravity-aura_ue_ins` | `py_info_AssetType_DataTable` | `import_AssetType_DataTable_understanding` |
| `antigravity-aura_ue_ins` | `py_info_AssetType_GameplayEffect` | `import_AssetType_GameplayEffect_understanding` |
| `antigravity-aura_ue_ins` | `py_info_AssetType_NiagaraSystem` | `import_AssetType_NiagaraSystem_understanding` |
| `antigravity-aura_ue_ins` | `py_info_AssetType_UserWidget` | `import_AssetType_UserWidget_understanding` |
| `antigravity-aura_ue_ins` | `py_info_IncludeOrImportModules` | `import_IncludeOrImportModules_understanding` |
| `antigravity-aura_ue_ins` | `py_info_PropertyModification` | `import_PropertyModification_understanding` |
| `antigravity-aura_ue_ed` | `get_objects_verification_screenshot` | `get_screenshot_of_objects_for_verification` |

---

## 2. 什么时候优先选 Aura 本地 MCP（而非 UE 5.9 `unreal_mcp`）？

| 场景 | 推荐优先工具 | 原因 |
| :--- | :--- | :--- |
| **一轮式 PIE 复合回归验证** | `ue_ed.run_verification_sequence` | 把「输入 → 等待 → 采样 → 截图」合并为 1 次 MCP 往返，极快 |
| **逐帧记录 Actor / Component / Socket 轨迹** | `start_state_recording` / `stop_state_recording` | 精确导出位置/属性时间序列，定位移动/抖动/枪口偏移最直接 |
| **连续画面录制与突发帧加密采样** | `start_pie_recording` → `record_burst` → `stop_pie_recording` → `attach_pie_frames` | 抓瞬时 VFX/射击/受击帧，按需抽帧避免爆上下文 |
| **PIE 场景一键摸底与活体修改** | `survey_pie_scene`、`pie_scene_edit`、`get_player_transform`、`set_player_transform` | 一次看清活体世界所有 Actor 与朝向，不用猜名字 |
| **无 PIE 离屏渲染 UMG & 像素精确测量** | `render_widget`、`measure_image`、`ui_snapshot`、`ui_wait_for`、`ui_perform` | 不启动 PIE 也能看控件几何；像素/颜色/框位直接量化测量 |
| **Enhanced Input 键位速查与绑定** | `get_input_mapping_context_keys`、`create_input_actions`、`add_input_action_to_mapping_context` | 直接按资产路径查 IMC 映射或添加 WASD/Modifier 绑定 |
| **Static Mesh 自动 UV 展开与贴图重烘焙** | `check_uv_mapping`、`auto_uv`、`autouv_and_retexture`、`bake_*` | 封装完整的 Modeling Mode AutoUV + Bake 流程 |
| **本地无 AI 法线贴图派生** | `ue_ins.derive_normal_map` | 确定性本地滤镜，像素对齐，不走云端 |
| **编辑器状态检查与 C++ 全量重编重启** | `ue_ins.get_editor_status`、`launch_unreal_project`、`ue_ed.rebuild_and_restart_editor` | 一键处理无头/完整编辑器状态与冷重启重编 |
| **蓝图组件属性、元数据 `specifiers`、子图与排版** | `get_blueprint_component_properties`、`edit_blueprint`、`tidy_blueprint_graph`、`collapse_graph`、`uncollapse_subgraph` | 补充 UE 5.9 Graph DSL 之外的快捷封装 |

> 其余如 **蓝图/动画蓝图整图编写（Graph DSL）**、**UAsset/CDO 结构化 JSON 读写（`ObjectToolset`）**、**MetaSounds / Niagara / PCG / StateTree / MVVM / CommonUI / ControlRig / IKRig / Sequencer / Perf / NavMesh / 控制台 / 项目设置** 等，直接使用 UE 5.9 原生 `unreal_mcp`，见 [UE 5.9 MCP 工具集速查手册](./ue5.9-mcp-toolsets.md)。

---

## 3. `antigravity-aura_ue_ins` 全量可调用工具（53/53）

### A. 编辑器生命周期与状态（4）
- `get_editor_status`：快速只读检查当前编辑器（完整/无头）、PID、工程路径、桥接端口与 UE 版本，**纯静默零副作用，排错首选**。
- `launch_unreal_project`：仅用户要求打开编辑器时调用。
- `shutdown_headless`：优雅关闭 Aura 启动的无头 UE 实例。
- `recompile_unreal_project`：针对无头模式下的 C++ Development Editor 目标重编译。

### B. 工程上下文、日志与检索（6）
- `get_unreal_output_logs`：读取 `<ProjectRoot>/Saved/Logs/<ProjectName>.log` 匹配行，排查报错与编译日志。
- `get_unreal_context`：读取编辑器当前选中项（**注意可能导出预览 PNG，按需调用**）。
- `query_unreal_project_assets`：按关键词快速检索项目资产浅层信息与路径。
- `get_available_actors_in_level`：按层级分页列出当前已加载关卡内的 Actor（`Label|FName|Class|SpatialInfo|Modifications`）。
- `quicksearch`：快速搜索本地索引（需核对返回磁盘路径是否属于当前打开的工程）。
- `get_code_examples`：检索 UE 引擎源码使用示例。

### C. 资产、蓝图、DataTable 与 GAS 只读检查（11）
- `get_asset_meta`：读取资产元数据（组件树、变量、事件/函数/宏/接口；参数 `asset_path` 带 `.AssetName`）。
- `get_asset_graph`：按确认后的图名读取蓝图节点图详情（构造函数内部图名通常为 `UserConstructionScript`）。
- `get_asset_structs`：读取蓝图引用的自定义结构体元数据（不用于查 `.h`/`.cpp`）。
- `get_blueprint_properties_specifiers`：读取蓝图属性的 specifiers（Category / Tooltip / BlueprintReadOnly 等）。
- `get_blueprint_material_properties`：读取蓝图组件的材质槽与材质属性。
- `read_datatable_keys` / `read_datatable_values`：按软路径读取 DataTable 的行键或行数据。
- `get_attribute_set` / `get_gameplay_tags` / `get_enums`：查询项目中的 GAS AttributeSet、GameplayTag、UEnum。
- `execute_unreal_python_readonly`：只读 UE Python 兜底查询。

### D. 本地确定性工具与源码检索（5）
- `derive_normal_map`：基于颜色/Albedo 贴图纯本地确定性生成切线空间法线贴图（无 AI，0 额度）。
- `search_geometry_scripts`：按方法名搜索 GeometryScript Python API 签名与用法示例。
- `lock_plan_layer`：校验并锁定关卡分解规划层（SitePlan L0 / BuildingShell L1 / 单层）。
- `grep` / `get_text_file_contents`：代码/文本检索（普通本地源码建议直接用 Antigravity 原生工具）。

### E. 本地知识库与最佳实践（27）
- **专项指南（10）**：`fetch_understandings`（**一次拉多类 UE Python 理解，优先于单类调用**）、`fetch_python_best_practices`、`fetch_gas_best_practices`、`fetch_ui_best_practices`、`fetch_timeline_best_practices`、`fetch_curve_best_practices`、`fetch_performance_best_practices`、`fetch_eqs_best_practices`、`fetch_animation_skill`、`fetch_level_design_skill`。
- **单类 UE Python 理解包（17）**：`import_AssetCreation_understanding`、`import_AssetRegistry_understanding`、`import_AssetType_Level_understanding`、`import_AssetValidation_understanding`、`import_Color_understanding`、`import_CurveAsset_understanding`、`import_FileSystem_understanding`、`import_Logs_understanding`、`import_Subsystems_understanding`，以及代理短别名 `py_info_ActorComponentsAndSubobjects`、`py_info_AssetType_Blueprint`、`py_info_AssetType_DataTable`、`py_info_AssetType_GameplayEffect`、`py_info_AssetType_NiagaraSystem`、`py_info_AssetType_UserWidget`、`py_info_IncludeOrImportModules`、`py_info_PropertyModification`。

---

## 4. `antigravity-aura_ue_ed` 全量可调用工具（107/107）

### A. 云端 Autopilot 与本地 PIE 实机自动化验收与录制（33：1 云端按需 + 32 本地零额度，按 Token 效率自由择优）
- **云端 Autopilot（1，按需选用，消耗 Aura 额度）**：`verification_agent`（适合长链路探索式 Playtest 与独立视角综合 `VERDICT`/`<Video>` 录像；调用前须确保资产已保存且 PIE 已停、不提前截 PIE/编辑器图防 4 MB `PAYLOAD_TOO_LARGE`、不手动开图改传 `relevant_data.level_name`、仅传已实测确认事实；运行至 `Recording stopped` 前会隔离手动 PIE 物理键鼠；若额度不足/限额/桥接失败则自动切回下方 32 个本地工具由当前 Antigravity 主模型接管）
- **PIE 控制与测试（8）**：`load_level`（PIE 前切换已保存关卡）、`create_easy_level_for_verification`、`start_pie`、`is_pie_active`（同时返回实时 GPU VRAM 预算与建议最大 PIE 实例数）、`stop_pie`、`wait_pie_seconds`（最多 30s）、`wait_pie_frames`（最多 600 帧）、`run_automation_tests`
- **一轮式复合验证（1）**：`run_verification_sequence`（把多步顺序 PIE 动作合并为一次往返）
- **输入与按键注入（6）**：`get_input_mapping_context_keys`（先查 IMC 绑定键位与 Modifier）、`inject_input_action`（按 Enhanced Input 资产路径直触，最稳）、`simulate_key_press`、`simulate_button_press`、`simulate_left_stick`、`simulate_right_stick`
- **PIE 场景巡检与活体编辑（6）**：`survey_pie_scene`（一次返回活体世界 Actor 列表与位置/朝向）、`get_player_transform`、`set_player_transform`、`get_actor_by_name_in_pie`、`get_actor_property_in_pie`、`pie_scene_edit`（单次往返批量改活体 PIE 场景）
- **帧抓取、属性轨迹与后台录屏（7）**：`capture_pie_frame`（带帧号与时间戳抓单帧）、`start_state_recording` / `stop_state_recording`（逐帧记录属性与 Component/Socket 世界坐标）、`start_pie_recording` / `stop_pie_recording`、`record_burst`（0.25–10s 高密抓拍瞬时事件）、`attach_pie_frames`（从录制清单按需附帧到上下文）
- **活体 UMG / Slate 调试与操控（4）**：`ui_snapshot`（结构化 UMG 控件树+几何，**优先于截图**）、`ui_wait_for`（帧精确等待 UI 条件）、`ui_perform`（批量 Slate 点击/双击/拖拽/滚动/输入）、`get_widget_property_in_pie`

### B. 编辑器截图、离屏 UMG 渲染与量化测量（4）
- `take_editor_screenshot`
- `get_objects_verification_screenshot`（上游 `get_screenshot_of_objects_for_verification`，自动框选目标 Actor 构图截图）
- `render_widget`（无需 PIE，离屏渲染 Widget Blueprint 并返回图与每个子控件几何）
- `measure_image`（精确量取图像颜色、边界框、元素位置并与参考图对比）

### C. 蓝图属性、组件、子图与细粒度节点（28）
> 蓝图节点逻辑批量读写优先用 UE 5.9 `unreal_mcp` 的 `BlueprintDslToolset`；下列工具用于组件属性、元数据 `specifiers`、布局整理、子图折叠或特殊节点微调：
- **属性与结构（8）**：`get_blueprint_properties`（参数 `soft_path_from_project_root` **不带** `.AssetName` 后缀）、`get_blueprint_component_properties`、`edit_blueprint`（改变量 Category/Tooltip 用 `specifiers` 且明确给 `type_hints`）、`create_blueprint_interface`、`compile_blueprint`（零错误编译自动落盘保存）、`delete_variable`、`replace_variable_reference`、`spawn_blueprint_actors`
- **节点、引脚与子图（20）**：`add_blueprint_node_to_strand`、`connect_blueprint_nodes`、`disconnect_blueprint_nodes`、`remove_blueprint_nodes`、`set_blueprint_node_properties`、`set_node_pins_defaults`、`insert_node_on_exec_wire`、`move_blueprint_nodes`、`add_blueprint_comment`、`tidy_blueprint_graph`、`rename_blueprint_node`、`rename_blueprint_graph`、`edit_custom_event_inputs`、`edit_function_signature`、`collapse_graph`、`uncollapse_subgraph`、`link_pin_to_tunnel`、`delete_pin_from_tunnel`、`move_node_into_subgraph`、`move_node_outof_subgraph`

### D. 资产、DataAsset、DataTable、结构体与枚举（9）
- `create_assets`、`get_data_asset_types`、`get_data_asset_type_info`、`edit_data_assets`、`add_or_replace_rows_in_data_table`、`remove_rows_from_data_table`、`edit_structure`、`edit_enumeration`、`create_gameplay_tag`

### E. 材质、UV 烘焙、UMG、输入、碰撞、时间轴/EQS/曲线与 C++/Python（20）
- **材质与 UV/网格后处理（8）**：`create_edit_material`、`check_uv_mapping`、`auto_uv`、`autouv_and_retexture`、`bake_all_mesh_textures`、`bake_texture_transfer`、`bake_texture_to_uv_channel`、`edit_mesh_postprocessing`
- **UMG（2）**：`edit_widget`（修改前先调 `fetch_ui_best_practices`）、`add_widget_property_binding`
- **Enhanced Input & 碰撞（3）**：`create_input_actions`、`add_input_action_to_mapping_context`（先调 `fetch_enhanced_input_skill`）、`edit_collision_channels`
- **时间轴 / EQS / 曲线（3）**：`edit_timeline`、`edit_eqs`、`edit_curve`
- **C++ 与 Python（4）**：`create_cpp_module`、`trigger_live_coding`（秒级热重载，注意 `.patch_N.exe` 不跨重启生效）、`rebuild_and_restart_editor`（冷重编持久更新主 DLL 并自动重开当前关卡）、`execute_unreal_python`

### F. 性能录制、Fab 与本地最佳实践（13）
- **CSV 性能录制与分析（3）**：`start_profiler_capture`、`stop_profiler_capture`、`analyze_profiler_capture`
- **Fab 浏览（2）**：`search_fab`、`add_fab_asset_to_project`（仅打开浏览器页面供用户手动添加）
- **本地指南与 VFX 校验（8）**：`fetch_blueprint_best_practices`、`fetch_audio_skill`、`fetch_enhanced_input_skill`、`fetch_material_best_practices`、`fetch_niagara_best_practices`、`fetch_niagara_skill`、`lock_vfx_plan`、`lock_edit_plan`

---

## 5. 已屏蔽的工具与 Autopilot 边界

- **已在 `mcp_config.json` 通过 `AURA_MCP_HIDDEN_TOOLS` 物理屏蔽**：
  - `ue_ins` 屏蔽 **13 个**云端评审/云端生成/内部工具：`review_blueprint`、`generate_images`、`edit_images`、`get_recent_generated_images`、`generate_character_motion`、`import_generated_motion`、`keep_generated_motion_file_only`、`generate_model_from_text`、`generate_model_from_image`、`rig_model_from_mesh`、`upgrade_model_textures`、`cancel_operation`、`create_or_edit_plan`。
  - `ue_ed` 屏蔽 **56 个**工具：
    - **19 个云端开发/生成/冗余工具**（仅放行 `verification_agent` 作云端 Autopilot）：`bp_agent`、`python_agent`、`material_agent`、`audio_agent`、`vfx_agent`、`level_design_agent`、`behavior_tree_agent`、`generate_audio`、`generate_music`、`get_python_script_text`、`search_unreal_python_api`、`create_new_todo_list`、`edit_todo_list`、`get_todo_list`、`create_text_file`、`edit_text_file`、`generate_cpp_file`、`edit_cpp_file`、`set_cpu_throttle_override`。
    - **37 个独立运行时不可用的 `"route": "epic"` 代理存根**（脱离 Aura 宿主会返回 `epic_tools_disabled` / `perf_unavailable`，其能力已全部由 UE 5.9 原生 `unreal_mcp` 覆盖）：`search_project_settings`、`get_project_settings`、`set_project_settings`、`reparent_blueprint`、`edit_blueprint_members`、`get_console_variables`、`set_console_variable`、`search_console_commands`、`run_console_command`、`get_object_properties`、`set_object_properties`、`read_undo_history`、`sample_frame_stats`、`inspect_profiler_capture`、`manage_assets`、`inspect_assets`、`inspect_plugins`、`inspect_metasound`、`author_metasound`、`edit_gameplay_tags`、`inspect_gameplay_tags`、`edit_tables`、`inspect_tables`、`edit_gas_assets`、`inspect_gameplay_cues`、`edit_level_actors`、`find_level_actors`、`get_editor_context`、`viewport_view`、`capture_diagnostic_view`、`list_view_modes`、`query_navigation`、`inspect_ability_system`、`run_cheat`、`inspect_ui_focus`、`find_ui_widgets`、`widget_lifetime_log`。
- **不接入 `aura` (`aura_specialist*`)**：彻底杜绝误触发开发类 Specialist 消耗 Aura credits。
- **PIE 验收自由择优与额度边界（以 Token Efficiency 与产出最大化为目标）**：
  - **本地 PIE 代理（0 Aura 额度）**：由当前 Antigravity 主模型（如 Neon）驱动第 4.A 节 32 个 `ue_ed` 本地 PIE 工具（`start_pie`、`run_verification_sequence`、`capture_pie_frame`、`measure_image`、`stop_pie` 等），适合快速定点回归、输入/位移/状态采样、多轮调参迭代与连续 PIE 启停。
  - **云端 Autopilot（按需选用）**：调用 `ue_ed.verification_agent`，适合长链路自主探索 Playtest 或需独立云端视角视频报告的综合验收；运行期间严禁并发写工程，且需待 `LogAuraGamerMedia: Recording stopped` 收尾后再手工进 PIE（否则手动 PIE 物理键鼠会被 `[Autopilot]` 拦截）。
  - **额度查询边界**：Aura 官方 `ue_ins` / `ue_ed` 均未提供公开的额度/余量读取工具，且严禁读取本机 `session.json`/`*_token.txt` 或探测未公开计费接口；遇到额度不足/5 小时或周限额报错时自动切回本地 PIE 代理完成验收。
