#!/usr/bin/env node
/**
 * Zero-dependency Aura Desktop App concurrent-agent conflict detector & surgical stopper.
 *
 * Why this exists:
 * - Antigravity's `ue_ins` / `ue_ed` MCP servers and Aura Desktop App's built-in agent (`codex.exe` +
 *   `harness/autopilot/mcp_front.py`) share the same live Unreal Editor bridge (`bridge_port` / `rc_port`).
 * - If Aura Desktop App is actively running an agent task on the same UE project while Antigravity edits
 *   assets or drives PIE, both agents collide (competing PIE start/stop, asset overwrites, auto-recovery races).
 * - Crucially, passive `Aura.exe --no-window` + `next/server.js` may serve as the local daemon for MCP/bridge,
 *   so stopping ONLY the competing agent (`codex.exe` + its child MCP/harness processes) avoids breaking MCP.
 *
 * Non-invasive / read-only safety:
 * - Never reads `session.json`, `*_token.txt`, cookies, or any credential/auth file.
 * - Inspects only OS process metadata and non-sensitive harness output directory timestamps.
 *
 * CLI Usage:
 *   node check-aura-conflict.mjs                   # exit 0 if safe, exit 2 if conflict detected
 *   node check-aura-conflict.mjs --json            # machine-readable JSON output
 *   node check-aura-conflict.mjs --stop-agent-only # stop ONLY competing Aura agent processes (preserves UE & MCP)
 */

import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_HARNESS_WINDOW_SEC = 90;
const DEFAULT_TIMEOUT_MS = 2000;
const DEFAULT_CACHE_TTL_MS = 3000;

let cachedReport = null;
let cachedAtMs = 0;

function getAuraLocalRoot() {
  if (process.platform === "win32") {
    const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
    return path.join(localAppData, "Aura", ".Aura");
  }
  return path.join(os.homedir(), ".aura");
}

function getLatestMtimeInDir(dirPath) {
  try {
    if (!fs.existsSync(dirPath)) return null;
    const entries = fs.readdirSync(dirPath);
    let latestMs = 0;
    let latestName = "";
    for (const name of entries) {
      if (/token|session\.json|auth|cred/i.test(name)) continue;
      try {
        const st = fs.statSync(path.join(dirPath, name));
        if (st.mtimeMs > latestMs) {
          latestMs = st.mtimeMs;
          latestName = name;
        }
      } catch {
        // Ignore transient/vanished temp files.
      }
    }
    return latestMs > 0 ? { mtimeMs: latestMs, file: latestName } : null;
  } catch {
    return null;
  }
}

function inspectRecentHarnessActivity(windowSec) {
  const auraRoot = getAuraLocalRoot();
  const now = Date.now();
  const candidates = [
    path.join(auraRoot, "harness", "tool-output"),
    path.join(auraRoot, "harness", "image-ledgers"),
  ];
  const recent = [];
  for (const dir of candidates) {
    const hit = getLatestMtimeInDir(dir);
    if (!hit) continue;
    const ageSec = Math.max(0, (now - hit.mtimeMs) / 1000);
    if (ageSec <= windowSec) {
      recent.push({
        dir: path.basename(dir),
        file: hit.file,
        ageSec: Number(ageSec.toFixed(1)),
      });
    }
  }
  return recent;
}

function queryProcessesWindows(timeoutMs) {
  const psScript = [
    "$ErrorActionPreference='SilentlyContinue'",
    "$procs = Get-CimInstance Win32_Process | Where-Object {",
    "  $_.Name -match '^(Aura|codex|UnrealEditor|python|node)(\\.exe)?$' -and",
    "  ($_.Name -match '^(Aura|codex|UnrealEditor)(\\.exe)?$' -or $_.CommandLine -match 'mcp-schema-proxy|mcp_front\\.py|unreal_editor\\.py|unreal_inspector\\.py')",
    "} | Select-Object ProcessId, ParentProcessId, Name, ExecutablePath, CommandLine",
    "$guiPids = @(Get-Process -Name Aura -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle -and $_.MainWindowTitle.Trim().Length -gt 0 } | ForEach-Object { @{ ProcessId = $_.Id; MainWindowTitle = $_.MainWindowTitle } })",
    "@{ processes = @($procs); guiWindows = $guiPids } | ConvertTo-Json -Depth 4 -Compress",
  ].join("\n");

  return new Promise((resolve, reject) => {
    const psExe = path.join(
      process.env.SystemRoot || "C:\\Windows",
      "System32",
      "WindowsPowerShell",
      "v1.0",
      "powershell.exe"
    );
    execFile(
      psExe,
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", psScript],
      { timeout: timeoutMs, windowsHide: true, maxBuffer: 2 * 1024 * 1024 },
      (err, stdout) => {
        if (err) {
          reject(err);
          return;
        }
        const trimmed = String(stdout || "").trim();
        if (!trimmed) {
          resolve({ processes: [], guiWindows: [] });
          return;
        }
        try {
          const parsed = JSON.parse(trimmed);
          const processes = Array.isArray(parsed.processes)
            ? parsed.processes
            : parsed.processes
              ? [parsed.processes]
              : [];
          const guiWindows = Array.isArray(parsed.guiWindows)
            ? parsed.guiWindows
            : parsed.guiWindows
              ? [parsed.guiWindows]
              : [];
          resolve({ processes, guiWindows });
        } catch (parseErr) {
          reject(parseErr);
        }
      }
    );
  });
}

function queryProcessesPosix(timeoutMs) {
  return new Promise((resolve, reject) => {
    execFile(
      "ps",
      ["-eo", "pid=,ppid=,comm=,args="],
      { timeout: timeoutMs, maxBuffer: 2 * 1024 * 1024 },
      (err, stdout) => {
        if (err) {
          reject(err);
          return;
        }
        const processes = [];
        for (const rawLine of String(stdout || "").split(/\r?\n/)) {
          const line = rawLine.trim();
          if (!line) continue;
          const m = /^(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/.exec(line);
          if (!m) continue;
          const name = m[3];
          const cmd = m[4];
          if (/aura|codex|UnrealEditor|mcp-schema-proxy|mcp_front\.py|unreal_editor\.py|unreal_inspector\.py/i.test(cmd)) {
            processes.push({
              ProcessId: Number(m[1]),
              ParentProcessId: Number(m[2]),
              Name: name,
              ExecutablePath: "",
              CommandLine: cmd,
            });
          }
        }
        resolve({ processes, guiWindows: [] });
      }
    );
  });
}

export function classifyAuraProcesses(processes, guiWindows = [], recentHarness = []) {
  const byPid = new Map();
  for (const p of processes) {
    if (p && typeof p.ProcessId === "number") {
      byPid.set(p.ProcessId, p);
    }
  }

  const proxyPids = new Set();
  const auraServerPids = new Set();
  const competingAgentPids = new Set();
  const standbyAgentPids = new Set();
  const competingAgents = [];
  const standbyAgents = [];
  const competingChildren = [];
  const standbyChildren = [];
  const unrealEditors = [];

  const hasVisibleDesktopGui = guiWindows.length > 0;
  const hasRecentHarnessWrites = recentHarness.length > 0;

  for (const p of processes) {
    const name = String(p.Name || "");
    const cmd = String(p.CommandLine || "");

    if (/mcp-schema-proxy\.mjs/i.test(cmd)) {
      proxyPids.add(p.ProcessId);
    }
    if (/^Aura(\.exe)?$/i.test(name) && /next[\\/]+server\.js/i.test(cmd)) {
      auraServerPids.add(p.ProcessId);
    }
    if (/^UnrealEditor(\.exe)?$/i.test(name)) {
      unrealEditors.push({ pid: p.ProcessId, cmd });
    }
  }

  for (const p of processes) {
    const name = String(p.Name || "");
    const exe = String(p.ExecutablePath || "");
    const cmd = String(p.CommandLine || "");

    const isAuraCodex =
      /^codex(\.exe)?$/i.test(name) && (/AuraClient/i.test(exe) || /AuraClient/i.test(cmd));
    if (!isAuraCodex) continue;

    // Passive `Aura.exe --no-window` (`next/server.js`) pre-warms an idle `codex.exe app-server`
    // and its standby MCP children (`mcp_front.py`, `unreal_inspector.py`, `unreal_editor.py`) even
    // when no Aura Desktop GUI window is open and no harness tool activity occurred recently.
    const isPassiveServerAppServer =
      auraServerPids.has(p.ParentProcessId) && /\bapp-server\b/i.test(cmd);
    const isIdleHeadlessStandby =
      isPassiveServerAppServer && !hasVisibleDesktopGui && !hasRecentHarnessWrites;

    if (isIdleHeadlessStandby) {
      standbyAgentPids.add(p.ProcessId);
      standbyAgents.push({
        pid: p.ProcessId,
        ppid: p.ParentProcessId,
        name,
        reason: "passive_aura_server_standby_codex",
      });
    } else {
      competingAgentPids.add(p.ProcessId);
      competingAgents.push({
        pid: p.ProcessId,
        ppid: p.ParentProcessId,
        name,
        reason: "aura_desktop_codex_agent",
      });
    }
  }

  for (const p of processes) {
    const name = String(p.Name || "");
    const cmd = String(p.CommandLine || "");
    const ppid = p.ParentProcessId;

    if (competingAgentPids.has(p.ProcessId) || standbyAgentPids.has(p.ProcessId)) continue;
    if (/^UnrealEditor(\.exe)?$/i.test(name)) continue;

    const isChildOfStandby = standbyAgentPids.has(ppid);

    if (/harness[\\/]+autopilot[\\/]+mcp_front\.py/i.test(cmd)) {
      if (isChildOfStandby) {
        standbyChildren.push({
          pid: p.ProcessId,
          ppid,
          name,
          reason: "standby_aura_harness_mcp_front",
        });
      } else {
        competingChildren.push({
          pid: p.ProcessId,
          ppid,
          name,
          reason: "aura_harness_mcp_front",
        });
      }
      continue;
    }

    if (isChildOfStandby) {
      standbyChildren.push({
        pid: p.ProcessId,
        ppid,
        name,
        reason: "standby_child_of_passive_codex",
      });
      continue;
    }

    if (competingAgentPids.has(ppid)) {
      competingChildren.push({
        pid: p.ProcessId,
        ppid,
        name,
        reason: "child_of_aura_codex_agent",
      });
      continue;
    }

    // Detect stray unreal_editor.py / unreal_inspector.py spawned by an external Aura agent (not our proxy, not passive server.js).
    if (/MCP[\\/]+unreal_(editor|inspector)\.py/i.test(cmd)) {
      if (!proxyPids.has(ppid) && !auraServerPids.has(ppid)) {
        const parent = byPid.get(ppid);
        const parentName = parent ? String(parent.Name || "") : "unknown";
        if (/codex|claude|aura/i.test(parentName)) {
          competingChildren.push({
            pid: p.ProcessId,
            ppid,
            name,
            reason: `external_aura_mcp_under_${parentName}`,
          });
        }
      }
    }
  }

  const hasActiveAgentWorkers = competingChildren.length > 0;
  // Treat as an active conflict whenever:
  // 1. Non-standby Aura/Codex MCP/harness workers are present; OR
  // 2. Visible Aura Desktop GUI has an agent or recent harness writes; OR
  // 3. Any competing agent exists alongside recent harness writes.
  // Headless `Aura.exe next/server.js -> codex.exe app-server` with 0 GUI windows and 0 recent harness
  // writes is classified as `idleCodexStandby=true, hasConflict=false` to eliminate false positives.
  const hasConflict =
    hasActiveAgentWorkers ||
    (hasVisibleDesktopGui && (competingAgents.length > 0 || hasRecentHarnessWrites)) ||
    (competingAgents.length > 0 && hasRecentHarnessWrites);
  const idleCodexStandby = standbyAgents.length > 0 && !hasConflict;

  return {
    checkedAt: new Date().toISOString(),
    hasConflict,
    idleCodexStandby,
    competingAgents,
    competingChildren,
    standbyAgents,
    standbyChildren,
    desktopGuiWindows: guiWindows,
    recentHarnessActivity: recentHarness,
    unrealEditorCount: unrealEditors.length,
    passiveAuraServerRunning: auraServerPids.size > 0,
    proxyCount: proxyPids.size,
  };
}

export async function detectAuraConflict(options = {}) {
  const harnessWindowSec = options.harnessWindowSec ?? DEFAULT_HARNESS_WINDOW_SEC;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const recentHarness = inspectRecentHarnessActivity(harnessWindowSec);
  const { processes, guiWindows } =
    process.platform === "win32"
      ? await queryProcessesWindows(timeoutMs)
      : await queryProcessesPosix(timeoutMs);
  return classifyAuraProcesses(processes, guiWindows, recentHarness);
}

export async function detectAuraConflictCached(options = {}) {
  const ttlMs = options.ttlMs ?? DEFAULT_CACHE_TTL_MS;
  const now = Date.now();
  if (cachedReport && now - cachedAtMs < ttlMs) {
    return cachedReport;
  }
  const report = await detectAuraConflict(options);
  cachedReport = report;
  cachedAtMs = Date.now();
  return report;
}

export async function stopCompetingAuraAgents(options = {}) {
  const forceStandby = Boolean(options.forceStandby);
  const report = await detectAuraConflict(options);
  if (!report.hasConflict && !(forceStandby && report.idleCodexStandby)) {
    return {
      stoppedPids: [],
      failed: [],
      preservedPassiveAuraServer: report.passiveAuraServerRunning,
      preservedUnrealEditors: report.unrealEditorCount,
      note: "No active competing Aura Desktop agent detected (idle standby preserved).",
    };
  }
  const pids = new Set([
    ...report.competingAgents.map((a) => a.pid),
    ...report.competingChildren.map((c) => c.pid),
    ...(forceStandby ? (report.standbyAgents || []).map((a) => a.pid) : []),
    ...(forceStandby ? (report.standbyChildren || []).map((c) => c.pid) : []),
  ]);

  const stopped = [];
  const failed = [];
  for (const pid of pids) {
    try {
      process.kill(pid, "SIGKILL");
      stopped.push(pid);
    } catch (err) {
      if (err && err.code === "ESRCH") {
        stopped.push(pid);
      } else {
        failed.push({ pid, error: err?.message || String(err) });
      }
    }
  }
  cachedReport = null;
  cachedAtMs = 0;
  return {
    stoppedPids: stopped,
    failed,
    preservedPassiveAuraServer: report.passiveAuraServerRunning,
    preservedUnrealEditors: report.unrealEditorCount,
  };
}

export function formatConflictMessage(report) {
  const parts = [];
  if (report.competingAgents.length > 0) {
    parts.push(
      `Aura Desktop Agent(s): ${report.competingAgents.map((a) => `${a.name}(PID=${a.pid})`).join(", ")}`
    );
  }
  if (report.competingChildren.length > 0) {
    parts.push(
      `Harness/MCP Worker(s): ${report.competingChildren.map((c) => `${c.name}(PID=${c.pid}, ${c.reason})`).join(", ")}`
    );
  }
  if (report.recentHarnessActivity.length > 0) {
    parts.push(
      `Recent harness activity: ${report.recentHarnessActivity.map((r) => `${r.dir}/${r.file} (${r.ageSec}s ago)`).join(", ")}`
    );
  }
  if (report.desktopGuiWindows.length > 0) {
    parts.push(
      `Aura GUI Window(s): ${report.desktopGuiWindows.map((w) => `PID=${w.ProcessId}("${w.MainWindowTitle}")`).join(", ")}`
    );
  }

  const scriptPath = fileURLToPath(import.meta.url);
  return [
    "CONFLICT BLOCKED: Aura Desktop App has an active competing agent session on the same Unreal Editor.",
    `Details: ${parts.join(" | ") || "active Aura Desktop harness detected"}`,
    "Action: Stop the Aura Desktop task first, or (when user-authorized) stop ONLY the competing Aura agent while keeping UnrealEditor & MCP alive:",
    `  node "${scriptPath}" --stop-agent-only`,
    "Do NOT kill passive Aura.exe --no-window / next/server.js blindly if MCP relies on it; to temporarily bypass this guard, set AURA_ALLOW_CONCURRENT=1.",
  ].join("\n");
}

async function runCli() {
  const args = new Set(process.argv.slice(2));
  const asJson = args.has("--json");
  const stopOnly = args.has("--stop-agent-only");
  const forceStandby = args.has("--include-standby");

  if (stopOnly) {
    const res = await stopCompetingAuraAgents({ forceStandby });
    if (asJson) {
      process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
    } else {
      process.stdout.write(
        res.stoppedPids.length > 0
          ? `Stopped competing Aura agent PID(s): ${res.stoppedPids.join(", ")} (UnrealEditor & MCP preserved)\n`
          : "No competing Aura Desktop agent processes found.\n"
      );
    }
    process.exit(res.failed.length > 0 ? 1 : 0);
  }

  const report = await detectAuraConflict();
  if (asJson) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } else if (report.hasConflict) {
    process.stdout.write(`${formatConflictMessage(report)}\n`);
  } else {
    const standbyInfo = report.idleCodexStandby
      ? `, idleStandbyCodex=${(report.standbyAgents || []).length}(workers=${(report.standbyChildren || []).length})`
      : "";
    process.stdout.write(
      `OK: No competing Aura Desktop agent active (UE editors=${report.unrealEditorCount}, passiveAuraServer=${report.passiveAuraServerRunning}${standbyInfo}).\n`
    );
  }
  process.exit(report.hasConflict ? 2 : 0);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  runCli().catch((err) => {
    process.stderr.write(`[check-aura-conflict] ${err?.message || err}\n`);
    process.exit(1);
  });
}
