import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { extractAgentId, sessionEntryReader } from "./session-entry.js";

export function isDashboard(sessionKey) {
  return /^agent:[^:]+:dashboard:[^:]+$/.test(sessionKey);
}

export async function dashboardEntries(api, ctx, map) {
  const { sessionKey } = ctx;
  const entries = [];
  if (Object.keys(map).some((key) => key.startsWith("custom-group:"))) {
    const { entry, source } = await sessionEntryReader.read({
      cfg: api.config, sessionKey, ctx, host: api.runtime?.agent?.session,
    });
    if (source.endsWith("error")) api.logger.warn("topic-context: could not read custom group");
    const group = typeof entry?.category === "string" ? entry.category.trim() : "";
    if (group && map["custom-group:" + group]) {
      entries.push({ name: group, ...map["custom-group:" + group] });
    }
  }
  const direct = map["session:" + sessionKey];
  if (direct) entries.push({ name: "Session", ...direct });
  return entries;
}

const digest = (text) => createHash("sha256").update(text).digest("hex");

// Track transitions, not just sets: A -> B -> A needs three distinct notices.
export function dashboardNotices(api) {
  const pending = new Map();
  const keyFor = (ctx, runId) => JSON.stringify([ctx.sessionKey, runId || ctx.sessionId]);
  return {
    async prepare(ctx, workspaceDir, paths, lines) {
      const system = api.runtime?.system;
      if (!system?.captureSessionGeneration || !system.postSessionNotice) return;
      const key = keyFor(ctx, ctx.runId);
      pending.delete(key);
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
      const generation = await system.captureSessionGeneration({
        agentId: extractAgentId(ctx.sessionKey, ctx), sessionKey: ctx.sessionKey,
      });
      if (!generation || (ctx.sessionId && generation.sessionId !== ctx.sessionId)) return;
      const text = lines.join("\n") || "📂 No topic files attached.";
      const id = digest(JSON.stringify([generation.sessionId, previous?.id, signature]));
      const state = { sessionId: generation.sessionId, id, signature, empty: !lines.length };
      // Some aborted runs never emit agent_end.
      if (pending.size >= 256) pending.delete(pending.keys().next().value);
      pending.set(key, { generation, text, marker, dir, state });
    },
    async flush(event, ctx) {
      const runKey = keyFor(ctx, ctx.runId || event.runId);
      const key = pending.has(runKey) ? runKey : keyFor(ctx);
      const item = pending.get(key);
      pending.delete(key);
      if (!item || !event.success) return;
      const { generation, text, marker, dir, state } = item;
      const result = await api.runtime.system.postSessionNotice({
        generation, idempotencyKey: "topic-context:" + state.id,
        notice: { type: "topic-context", text, data: {} },
      });
      if (result.status === "posted") {
        mkdirSync(dir, { recursive: true });
        writeFileSync(marker, JSON.stringify(state), { mode: 0o600 });
      } else if (result.status === "failed") {
        api.logger.warn("topic-context: dashboard notice failed at " + result.stage);
      }
    },
  };
}
