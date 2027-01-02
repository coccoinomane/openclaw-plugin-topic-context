import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { extractAgentId, sessionEntryReader } from "./session-entry.js";

export function isDashboard(sessionKey) {
  return /^agent:[^:]+:dashboard:[^:]+$/.test(sessionKey);
}

async function dashboardGroup(api, ctx) {
  const agentId = extractAgentId(ctx.sessionKey);
  const seen = new Set();
  let key = ctx.sessionKey;
  while (typeof key === "string" && isDashboard(key) && extractAgentId(key) === agentId && !seen.has(key) && seen.size < 128) {
    seen.add(key);
    const { entry, source } = await sessionEntryReader.read({
      cfg: api.config, sessionKey: key, host: api.runtime?.agent?.session,
      // The hook's entry describes the current chat, never an ancestor.
      ctx: key === ctx.sessionKey ? ctx : { agentId },
    });
    if (source.endsWith("error")) api.logger.warn("topic-context: could not read custom group");
    const group = typeof entry?.category === "string" ? entry.category.trim() : "";
    if (group || !entry || entry.sidebarRoot || entry.sidebarParentHidden) return group;
    key = entry.$sidebarParentKey ?? entry.sidebarParentKey ?? entry.parentSessionKey;
  }
  return "";
}

export async function dashboardEntries(api, ctx, map) {
  const { sessionKey } = ctx;
  const entries = [];
  if (Object.keys(map).some((key) => key.startsWith("custom-group:"))) {
    const group = await dashboardGroup(api, ctx);
    if (group && map["custom-group:" + group]) {
      entries.push({ name: group, ...map["custom-group:" + group] });
    }
  }
  const direct = map["session:" + sessionKey];
  if (direct) entries.push({ name: "Session", ...direct });
  return entries;
}

const digest = (text) => createHash("sha256").update(text).digest("hex");

// A slow notification must leave time for the prompt hook to return the notes.
export async function notifyDashboard(api, ctx, workspaceDir, paths, lines) {
  const system = api.runtime?.system;
  if (!system?.captureSessionGeneration || !system.postSessionNotice) return;
  const dir = join(workspaceDir, "topics", ".state");
  const marker = join(dir, "dashboard-" + digest(ctx.sessionKey) + ".json");
  let previous;
  try {
    previous = JSON.parse(readFileSync(marker, "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") api.logger.warn("topic-context: unreadable dashboard marker");
  }
  if (!lines.length && (!previous || previous.sessionId !== ctx.sessionId || previous.empty)) return;
  const signature = digest(JSON.stringify([paths, lines]));
  if (previous?.sessionId === ctx.sessionId && previous?.signature === signature) return;

  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error("dashboard notice timed out")), 1500);
  });
  try {
    const generation = await Promise.race([system.captureSessionGeneration({
      agentId: extractAgentId(ctx.sessionKey, ctx), sessionKey: ctx.sessionKey,
    }), timeout]);
    if (!generation || (ctx.sessionId && generation.sessionId !== ctx.sessionId)) return;
    const text = lines.join("\n") || "📂 No topic files attached.";
    // Include the previous notice so A -> B -> A produces three distinct IDs.
    const id = digest(JSON.stringify([generation.sessionId, previous?.id, signature]));
    ctx.hookInvocation?.assertActive?.();
    const result = await Promise.race([system.postSessionNotice({
      generation, idempotencyKey: "topic-context:" + id,
      notice: { type: "topic-context", text, data: {}, viewVersion: 1 },
    }), timeout]);
    if (result.status === "posted") {
      const state = { sessionId: generation.sessionId, id, signature, empty: !lines.length };
      mkdirSync(dir, { recursive: true });
      writeFileSync(marker, JSON.stringify(state), { mode: 0o600 });
    } else if (result.status === "failed") {
      api.logger.warn("topic-context: dashboard notice failed at " + result.stage);
    }
  } finally {
    clearTimeout(timer);
  }
}
