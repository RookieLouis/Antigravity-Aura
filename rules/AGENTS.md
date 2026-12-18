# Unreal / Aura 本地开发红线

- **零额度开发 + PIE 验收按需择优原则**：所有 UE 资产排查、蓝图/材质/UMG/GAS/C++/关卡修改与编译，均由当前 Antigravity 模型通过本地 `unreal_mcp`、`ue_ins`、`ue_ed` 免费完成（屏蔽所有开发/生成类云端代理 `bp_agent`/`python_agent`/`*_agent` 与云端生图/建模/动作工具）；**仅放行 `ue_ed.verification_agent`（Aura 云端 Autopilot）供 PIE 实机验收按需选用**。
- **PIE 实机验收自由择优策略（以 Token Efficiency 与产出最大化为目标）**：不机械绑定单一验收通道，根据任务复杂度、上下文开销、耗时与额度状况在以下两套方案间自由择优：
  1. **本地 PIE 代理（Antigravity Neon 驱动 `ue_ed` 本地 PIE 工具链，0 Aura 额度）**：适用于**快速定点回归、纯数值/状态/输入位移验证、逐像素调参迭代、多轮连续启停 PIE，或额度受限/需避免云端等待与输入隔离**的场景。通过 `start_pie` → `run_verification_sequence` / `survey_pie_scene` / `inject_input_action` / `simulate_key_press` / `capture_pie_frame` / `start_pie_recording` / `record_burst` / `start_state_recording` / `ui_snapshot` / `measure_image` → `stop_pie` 秒级闭环，不优先用 UE 5.9 `StartPIE` + 手写 Python 截图替代。
  2. **云端 Autopilot（`ue_ed.verification_agent`，消耗 Aura 额度）**：适用于**长链路自主探索式 Playtest、多阶段玩法综合验收，或需要独立云端视角与 `<Video>` 录像的综合 `VERDICT` 报告**的场景。调用前须确保资产已落盘、本地 PIE 已关闭、不提前截 PIE/编辑器图防 4 MB `PAYLOAD_TOO_LARGE`、不手动切换关卡而传 `relevant_data.level_name`、只传已实测确认的事实；严禁读取 `session.json`/`*_token.txt` 或探测未公开计费接口，若返回额度不足、5 小时/周限额耗尽或桥接不可用，立即自动切换回本地 `ue_ed` PIE 工具链。
- **避免并发写冲突与输入隔离干扰**：云端 Autopilot（`verification_agent`）或本地 PIE 后台录制运行期间，禁止对同一 UE 工程执行资产、蓝图或关卡写入操作；云端 Autopilot 未结束录制（`LogAuraGamerMedia: Recording stopped`）前会屏蔽手动 PIE 的物理键鼠输入，须待其完全收尾后再手工进 PIE。
- **先查后改与路径核实**：修改任何 UE 资产前，先只读确认当前连接的实际工程与规范软对象路径（如 `/Game/.../BP_Name.BP_Name`），不猜测路径、不混淆不同工程的资产。
- **修改前必须备份**：改动 UE 资产、源码或配置前，先将受影响原文件备份到 `D:\02 GameDev\03_Backup\Aura\<月份>月\<task>\<timestamp>\`（时区 `Asia/Shanghai`，月份不补零），不要把备份放进会被资产注册表扫描的 `Content` 目录。
- **具体操作按需加载 Skill**：执行 UE 资产读写、蓝图节点编辑、编译或 PIE 验证前，先读取 `unreal-workflow` Skill；排查 MCP 连接或 Schema 问题时读取 `aura-diagnostics` Skill。
- **UE5 架构与 C++ 规范 Skill 自动协同**：若当前环境已安装 `ue5-architecture` 与 `ue5-epic-cpp-standard`，按其职责边界自动协同调用——涉及新系统架构、职责划分、跨系统通信、Blueprint→C++ 迁移或 Content 目录组织时先读 `ue5-architecture`；涉及 UE C++ 编写/修改/Review 或 UE 资产命名规范时先读 `ue5-epic-cpp-standard`（普通语法解释、单点 Bug 修复、简单属性修改或纯蓝图节点微调不强行触发）。
- **工具与流程问题上报**：实践中若发现 MCP 工具缺陷、参数/Schema 偏差、流程绕路、规则过时或值得沉淀的新坑点，在交付末尾必须单列「工具与流程改进建议」小节简明上报（无实际问题时不凑数），供用户迭代优化 Skill 与工具；未经同意不擅自修改插件文件。
