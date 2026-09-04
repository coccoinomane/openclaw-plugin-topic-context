import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSessionEntryReader } from "../session-entry.js";

test("session entry reader prefers hook-provided identity", async () => {
  let loaded = false;
  let legacy = false;
  const reader = createSessionEntryReader({
    loadRuntime: async () => { loaded = true; return { getSessionEntry: () => ({ bad: true }) }; },
    legacyReader: () => { legacy = true; return { bad: true }; },
  });

  const result = await reader.read({ sessionKey: "agent:main:telegram:group:-100:topic:5", ctx: { sessionEntry: { lastAccountId: "work" } } });

  assert.deepEqual(result, { entry: { lastAccountId: "work" }, source: "hook" });
  assert.equal(loaded, false);
  assert.equal(legacy, false);
});

test("session entry reader uses the canonical runtime helper", async () => {
  let received;
  let legacy = false;
  const reader = createSessionEntryReader({
    loadRuntime: async () => ({
      resolveStorePath: (store, options) => `${store}:${options.agentId}`,
      getSessionEntry: (params) => { received = params; return { lastAccountId: "work" }; },
    }),
    legacyReader: () => { legacy = true; return { bad: true }; },
  });

  const result = await reader.read({
    cfg: { session: { store: "~/sessions-{agentId}.json" } },
    sessionKey: "agent:worker:telegram:group:-100:topic:5",
    ctx: {},
  });

  assert.deepEqual(result, { entry: { lastAccountId: "work" }, source: "canonical" });
  assert.equal(received.sessionKey, "agent:worker:telegram:group:-100:topic:5");
  assert.equal(received.agentId, "worker");
  assert.equal(received.storePath, "~/sessions-{agentId}.json:worker");
  assert.equal(legacy, false);
});

test("session entry reader falls back only when the host has no helper", async () => {
  let legacyCalls = 0;
  const reader = createSessionEntryReader({
    loadRuntime: async () => ({}),
    legacyReader: () => { legacyCalls += 1; return { lastAccountId: "legacy" }; },
  });

  const result = await reader.read({ sessionKey: "agent:main:telegram:group:-100:topic:5", ctx: {} });

  assert.deepEqual(result, { entry: { lastAccountId: "legacy" }, source: "legacy" });
  assert.equal(legacyCalls, 1);
});

test("legacy compatibility reads a nonempty sessions.json fixture on a host without the helper", async () => {
  const stateDir = mkdtempSync(join(tmpdir(), "topic-context-legacy-"));
  const sessionKey = "agent:main:telegram:group:-100:topic:5";
  const sessionsDir = join(stateDir, "agents", "main", "sessions");
  mkdirSync(sessionsDir, { recursive: true });
  writeFileSync(join(sessionsDir, "sessions.json"), JSON.stringify({ sessions: { [sessionKey]: { lastAccountId: "legacy" } } }));
  const previousStateDir = process.env.OPENCLAW_STATE_DIR;
  delete process.env.OPENCLAW_STATE_DIR;
  const previousHome = process.env.OPENCLAW_HOME;
  process.env.OPENCLAW_HOME = stateDir;
  try {
    const result = await createSessionEntryReader({ loadRuntime: async () => null }).read({ sessionKey, ctx: {} });
    assert.deepEqual(result, { entry: { lastAccountId: "legacy" }, source: "legacy" });
  } finally {
    if (previousStateDir === undefined) delete process.env.OPENCLAW_STATE_DIR;
    else process.env.OPENCLAW_STATE_DIR = previousStateDir;
    if (previousHome === undefined) delete process.env.OPENCLAW_HOME;
    else process.env.OPENCLAW_HOME = previousHome;
    rmSync(stateDir, { recursive: true, force: true });
  }
});

test("session entry reader does not use legacy files after a canonical error", async () => {
  let legacyCalls = 0;
  const reader = createSessionEntryReader({
    loadRuntime: async () => ({ getSessionEntry: () => { throw new Error("sqlite unavailable"); } }),
    legacyReader: () => { legacyCalls += 1; return { bad: true }; },
    logger: { error() {} },
  });

  const result = await reader.read({ sessionKey: "agent:main:telegram:group:-100:topic:5", ctx: {} });

  assert.equal(result.source, "canonical-error");
  assert.equal(result.entry, null);
  assert.equal(legacyCalls, 0);
});

test("session entry reader fails closed when the runtime module itself errors", async () => {
  let legacyCalls = 0;
  const reader = createSessionEntryReader({
    loadRuntime: async () => { throw new Error("broken runtime module"); },
    legacyReader: () => { legacyCalls += 1; return { stale: true }; },
    logger: { error() {} },
  });

  const result = await reader.read({ sessionKey: "agent:main:telegram:group:-100:topic:5", ctx: {} });

  assert.equal(result.source, "runtime-error");
  assert.equal(result.entry, null);
  assert.equal(legacyCalls, 0);
});
