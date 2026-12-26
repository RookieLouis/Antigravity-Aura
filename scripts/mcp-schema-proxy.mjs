#!/usr/bin/env node
/**
 * Lightweight zero-dependency MCP Stdio Schema Normalizer & Name-Length Proxy.
 *
 * Why this exists:
 * - Antigravity prefixes plugin MCP tools as `mcp_<plugin>_<server>_<tool>` and drops tools whose
 *   prefixed name exceeds 64 characters (saving them with `parameters: null` and rejecting calls).
 * - Some Python FastMCP servers emit `$defs`/`$ref` or `default: null` on non-nullable fields.
 *
 * This proxy spawns the target stdio MCP server unchanged (without touching its source code),
 * transparently forwards all JSON-RPC traffic, normalizes `tools/list` inputSchemas, deterministically
 * aliases over-length tool names within `--max-name-len`, and maps `tools/call` back to the exact
 * upstream tool name.
 *
 * Usage:
 *   node mcp-schema-proxy.mjs --max-name-len 36 -- <command> [args...]
 */

import { spawn, execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const DEFAULT_CONFLICT_MODULE_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "check-aura-conflict.mjs"
);

/**
 * Hot-reloading loader for `check-aura-conflict.mjs`.
 * Checks disk `mtimeMs` (sub-millisecond) and re-imports with a cache-busting query string
 * whenever the conflict script changes on disk, so long-lived MCP proxy processes pick up
 * conflict-guard fixes immediately without restarting the MCP session.
 */
export function createConflictGuardLoader(modulePath = DEFAULT_CONFLICT_MODULE_PATH) {
  let loadedMtimeMs = null;
  let loadedModule = null;

  return async function loadConflictGuardModule() {
    let st;
    try {
      st = fs.statSync(modulePath);
    } catch (err) {
      if (loadedModule) {
        process.stderr.write(
          `[mcp-schema-proxy] conflict guard stat failed, keeping last good module: ${err?.message || err}\n`
        );
        return loadedModule;
      }
      throw err;
    }

    if (loadedModule && st.mtimeMs === loadedMtimeMs) {
      return loadedModule;
    }

    const importUrl = new URL(pathToFileURL(modulePath).href);
    importUrl.searchParams.set("mtime", String(st.mtimeMs));

    try {
      const mod = await import(importUrl.href);
      if (
        typeof mod?.detectAuraConflictCached !== "function" ||
        typeof mod?.formatConflictMessage !== "function"
      ) {
        throw new Error("conflict guard module missing required exports");
      }
      loadedModule = mod;
      loadedMtimeMs = st.mtimeMs;
      return loadedModule;
    } catch (err) {
      if (loadedModule) {
        process.stderr.write(
          `[mcp-schema-proxy] conflict guard hot-reload failed, keeping last good module: ${err?.message || err}\n`
        );
        return loadedModule;
      }
      throw err;
    }
  };
}

const loadDefaultConflictGuard = createConflictGuardLoader();

const READABLE_OVERRIDES = {
  get_screenshot_of_objects_for_verification: "get_objects_verification_screenshot",
};

// Pure read-only ue_ed tools that are safe even while inspecting a conflict.
const READ_ONLY_GUARD_EXEMPT_TOOLS = new Set([
  "is_pie_active",
  "get_actor_by_name_in_pie",
  "get_actor_property_in_pie",
  "get_player_transform",
  "get_widget_property_in_pie",
  "get_blueprint_properties",
  "get_blueprint_component_properties",
  "get_data_asset_types",
  "get_data_asset_type_info",
  "get_input_mapping_context_keys",
  "ui_snapshot",
  "survey_pie_scene",
  "search_fab",
  "measure_image",
  "attach_pie_frames",
]);

function isMutatingOrPieTool(toolName) {
  if (!toolName || typeof toolName !== "string") return false;
  if (READ_ONLY_GUARD_EXEMPT_TOOLS.has(toolName)) return false;
  if (toolName.startsWith("fetch_") || toolName.startsWith("py_info_")) return false;
  return true;
}

function resolveRef(ref, rootDefs, seen) {
  if (typeof ref !== "string") return null;
  const match = /^#\/(?:\$defs|definitions)\/(.+)$/.exec(ref);
  if (!match) return null;
  const key = match[1].replace(/~1/g, "/").replace(/~0/g, "~");
  if (!rootDefs || !(key in rootDefs)) return null;
  if (seen.has(key)) return { type: "object" };
  const nextSeen = new Set(seen);
  nextSeen.add(key);
  return normalizeNode(rootDefs[key], rootDefs, nextSeen);
}

function allowsNull(node) {
  if (!node || typeof node !== "object") return false;
  if (node.type === "null") return true;
  if (Array.isArray(node.type) && node.type.includes("null")) return true;
  for (const key of ["anyOf", "oneOf"]) {
    if (Array.isArray(node[key]) && node[key].some((branch) => allowsNull(branch))) {
      return true;
    }
  }
  return false;
}

function normalizeNode(node, rootDefs, seen = new Set()) {
  if (Array.isArray(node)) {
    return node.map((item) => normalizeNode(item, rootDefs, seen));
  }
  if (!node || typeof node !== "object") return node;

  if (typeof node.$ref === "string") {
    const resolved = resolveRef(node.$ref, rootDefs, seen);
    if (resolved && typeof resolved === "object") {
      const merged = { ...resolved };
      for (const [k, v] of Object.entries(node)) {
        if (k !== "$ref") merged[k] = normalizeNode(v, rootDefs, seen);
      }
      return merged;
    }
  }

  const out = {};
  for (const [k, v] of Object.entries(node)) {
    if (k === "$defs" || k === "definitions") continue;
    out[k] = normalizeNode(v, rootDefs, seen);
  }

  if (out.default === null && typeof out.type === "string" && out.type !== "null" && !allowsNull(out)) {
    delete out.default;
  }

  return out;
}

export function normalizeSchema(inputSchema) {
  if (!inputSchema || typeof inputSchema !== "object" || Array.isArray(inputSchema)) {
    return { type: "object", properties: {} };
  }
  const rootDefs = {
    ...(inputSchema.definitions && typeof inputSchema.definitions === "object" ? inputSchema.definitions : {}),
    ...(inputSchema.$defs && typeof inputSchema.$defs === "object" ? inputSchema.$defs : {}),
  };
  const normalized = normalizeNode(inputSchema, rootDefs, new Set());
  if (!normalized || typeof normalized !== "object") {
    return { type: "object", properties: {} };
  }
  if (!normalized.type) normalized.type = "object";
  if (normalized.type === "object" && (!normalized.properties || typeof normalized.properties !== "object")) {
    normalized.properties = {};
  }
  return normalized;
}

export function shortenToolName(name, maxLen, usedNames) {
  if (!maxLen || maxLen < 8 || name.length <= maxLen) return name;

  let candidate = READABLE_OVERRIDES[name] || name;
  if (candidate.length > maxLen) {
    const impMatch = /^import_(.+)_understanding$/.exec(candidate);
    if (impMatch) {
      candidate = `py_info_${impMatch[1]}`;
    }
  }

  if (candidate.length <= maxLen && !usedNames.has(candidate)) {
    return candidate;
  }

  const hash = crypto.createHash("sha256").update(name).digest("hex").slice(0, 4);
  const baseLimit = Math.max(4, maxLen - 5);
  let base = candidate.slice(0, baseLimit).replace(/_+$/, "");
  if (!base) base = "tool";
  let result = `${base}_${hash}`;

  let counter = 1;
  while (usedNames.has(result)) {
    const suffix = `${hash}${counter}`;
    result = `${candidate.slice(0, Math.max(2, maxLen - suffix.length - 1))}_${suffix}`;
    counter += 1;
  }
  return result;
}

export function transformToolsListResult(result, maxNameLen, aliasToOriginal) {
  if (!result || !Array.isArray(result.tools)) return result;
  const usedNames = new Set();
  for (const tool of result.tools) {
    if (tool && typeof tool.name === "string" && (!maxNameLen || tool.name.length <= maxNameLen)) {
      usedNames.add(tool.name);
    }
  }

  const nextTools = result.tools.map((tool) => {
    if (!tool || typeof tool !== "object") return tool;
    const origName = typeof tool.name === "string" ? tool.name : "";
    const outName = shortenToolName(origName, maxNameLen, usedNames);
    usedNames.add(outName);
    const aliased = outName !== origName;
    if (aliased) {
      aliasToOriginal.set(outName, origName);
    }
    const baseDesc = typeof tool.description === "string" ? tool.description : "";
    const description = aliased
      ? `[Upstream MCP tool: ${origName}] ${baseDesc}`
      : baseDesc;
    return {
      ...tool,
      name: outName,
      description,
      inputSchema: normalizeSchema(tool.inputSchema),
    };
  });

  return { ...result, tools: nextTools };
}

function parseCliArgs(argv) {
  const sepIndex = argv.indexOf("--");
  const flagArgs = sepIndex >= 0 ? argv.slice(0, sepIndex) : [];
  const cmdArgs = sepIndex >= 0 ? argv.slice(sepIndex + 1) : argv;

  let maxNameLen = Number.parseInt(process.env.MCP_PROXY_MAX_NAME_LEN ?? "36", 10);
  if (!Number.isFinite(maxNameLen) || maxNameLen < 0) maxNameLen = 36;
  let guardAuraConflict = null;

  for (let i = 0; i < flagArgs.length; i += 1) {
    const flag = flagArgs[i];
    if (flag === "--max-name-len" && i + 1 < flagArgs.length) {
      const parsed = Number.parseInt(flagArgs[i + 1], 10);
      if (Number.isFinite(parsed) && parsed >= 0) maxNameLen = parsed;
      i += 1;
    } else if (flag.startsWith("--max-name-len=")) {
      const parsed = Number.parseInt(flag.slice("--max-name-len=".length), 10);
      if (Number.isFinite(parsed) && parsed >= 0) maxNameLen = parsed;
    } else if (flag === "--guard-aura-conflict") {
      guardAuraConflict = true;
    } else if (flag === "--no-guard-aura-conflict") {
      guardAuraConflict = false;
    }
  }

  if (cmdArgs.length === 0) {
    throw new Error("Usage: node mcp-schema-proxy.mjs [--max-name-len N] [--guard-aura-conflict] -- <command> [args...]");
  }
  const command = cmdArgs[0];
  const args = cmdArgs.slice(1);
  // Default-enable conflict guard for unreal_editor.py (mutating/PIE server) unless disabled.
  const isEditorServer = args.some((a) => /unreal_editor\.py$/i.test(String(a)));
  const enableGuard = guardAuraConflict !== null ? guardAuraConflict : isEditorServer;
  return { maxNameLen, enableGuard, command, args };
}

function killChildTree(child) {
  if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return;
  if (process.platform === "win32") {
    const taskkill = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "taskkill.exe");
    execFile(taskkill, ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true }, () => {
      try { child.kill("SIGKILL"); } catch { /* already exited */ }
    });
  } else {
    try { child.kill("SIGTERM"); } catch { /* already exited */ }
  }
}

function createLineParser(onLine) {
  let buffer = "";
  return (chunk) => {
    buffer += chunk.toString("utf8");
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      if (line.trim()) onLine(line);
    }
  };
}

function runProxy() {
  const { maxNameLen, enableGuard, command, args } = parseCliArgs(process.argv.slice(2));
  const child = spawn(command, args, {
    stdio: ["pipe", "pipe", "inherit"],
    env: process.env,
    windowsHide: true,
  });

  const listRequestIds = new Set();
  const aliasToOriginal = new Map();
  let inboundChain = Promise.resolve();

  const sendToChild = (objOrRaw) => {
    if (child.stdin.destroyed || child.exitCode !== null) return;
    const text = typeof objOrRaw === "string" ? objOrRaw : JSON.stringify(objOrRaw);
    child.stdin.write(`${text}\n`);
  };

  const sendToParent = (objOrRaw) => {
    if (process.stdout.destroyed) return;
    const text = typeof objOrRaw === "string" ? objOrRaw : JSON.stringify(objOrRaw);
    process.stdout.write(`${text}\n`);
  };

  const handleInboundLine = async (line) => {
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      sendToChild(line);
      return;
    }

    if (msg && typeof msg === "object") {
      if (msg.method === "tools/list" && msg.id !== undefined && msg.id !== null) {
        listRequestIds.add(String(msg.id));
      } else if (msg.method === "tools/call" && msg.params && typeof msg.params.name === "string") {
        const mapped = aliasToOriginal.get(msg.params.name);
        const effectiveTool = mapped || msg.params.name;
        if (mapped) {
          msg = { ...msg, params: { ...msg.params, name: mapped } };
        }

        if (
          enableGuard &&
          process.env.AURA_ALLOW_CONCURRENT !== "1" &&
          isMutatingOrPieTool(effectiveTool) &&
          msg.id !== undefined &&
          msg.id !== null
        ) {
          try {
            const { detectAuraConflictCached, formatConflictMessage } = await loadDefaultConflictGuard();
            const report = await detectAuraConflictCached({ ttlMs: 3000, timeoutMs: 1800 });
            if (report && report.hasConflict) {
              sendToParent({
                jsonrpc: "2.0",
                id: msg.id,
                result: {
                  isError: true,
                  content: [
                    {
                      type: "text",
                      text: formatConflictMessage(report),
                    },
                  ],
                },
              });
              return;
            }
          } catch (err) {
            // Fail open so transient OS inspection glitches never break the MCP channel.
            process.stderr.write(`[mcp-schema-proxy] conflict guard check skipped: ${err?.message || err}\n`);
          }
        }
      }
    }
    sendToChild(msg);
  };

  process.stdin.on(
    "data",
    createLineParser((line) => {
      inboundChain = inboundChain.then(() => handleInboundLine(line));
    })
  );

  child.stdout.on(
    "data",
    createLineParser((line) => {
      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        sendToParent(line);
        return;
      }

      if (msg && typeof msg === "object" && msg.id !== undefined && msg.id !== null) {
        const key = String(msg.id);
        if (listRequestIds.has(key)) {
          listRequestIds.delete(key);
          if (msg.result && Array.isArray(msg.result.tools)) {
            msg = {
              ...msg,
              result: transformToolsListResult(msg.result, maxNameLen, aliasToOriginal),
            };
          }
        }
      }
      sendToParent(msg);
    })
  );

  const shutdown = () => {
    try { child.stdin.end(); } catch { /* ignore */ }
    setTimeout(() => killChildTree(child), 500).unref();
  };

  process.stdin.on("end", shutdown);
  process.stdin.on("close", shutdown);
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  child.on("error", (err) => {
    process.stderr.write(`[mcp-schema-proxy] failed to start child: ${err.message}\n`);
    process.exit(1);
  });

  child.on("exit", (code) => {
    process.exit(code ?? 0);
  });
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  try {
    runProxy();
  } catch (err) {
    process.stderr.write(`[mcp-schema-proxy] ${err.message}\n`);
    process.exit(1);
  }
}
