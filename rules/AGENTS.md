# Unreal / Aura 本地开发红线

- **零 Aura 额度原则**：所有 UE 资产排查、蓝图/材质/UMG/GAS/C++/关卡修改、编译与常规 PIE 验证，均由当前 Antigravity 模型直接通过本地 `unreal_mcp`、`unreal_inspector`、`unreal_editor` 完成；**除用户明确要求使用 Autopilot 做实机长时 Playtest 外，不调用任何消耗 Aura 额度的云端代理（如 `aura_specialist`、`*_agent`）或云端生成服务**。
- **避免并发写冲突**：Autopilot 或 PIE 后台录制运行期间，禁止对同一 UE 工程执行资产、蓝图或关卡写入操作。
- **先查后改与路径核实**：修改任何 UE 资产前，先只读确认当前连接的实际工程与规范软对象路径（如 `/Game/.../BP_Name.BP_Name`），不猜测路径、不混淆不同工程的资产。
- **修改前必须备份**：改动 UE 资产、源码或配置前，先将受影响原文件备份到 `D:\02 GameDev\03_Backup\Aura\<月份>月\<task>\<timestamp>\`（时区 `Asia/Shanghai`，月份不补零），不要把备份放进会被资产注册表扫描的 `Content` 目录。
- **具体操作按需加载 Skill**：执行 UE 资产读写、蓝图节点编辑、编译或 PIE 验证前，先读取 `unreal-workflow` Skill。
- **工具与流程问题上报**：实践中若发现 MCP 工具缺陷、参数/Schema 偏差、流程绕路、规则过时或值得沉淀的新坑点，在交付末尾必须单列「工具与流程改进建议」小节简明上报（无实际问题时不凑数），供用户迭代优化 Skill 与工具；未经同意不擅自修改插件文件。
