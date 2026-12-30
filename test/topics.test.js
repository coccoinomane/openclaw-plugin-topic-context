import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { registerHooks } from "node:module";

// Only the plugin entry wrapper requires the host package.
const shim = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "openclaw/plugin-sdk/plugin-entry") {
      return { shortCircuit: true, url: "data:text/javascript,export const definePluginEntry = x => x" };
    }
    return next(specifier, context);
  },
});
const { default: plugin } = await import("../index.js");
shim.deregister();
const sessionKey = "agent:main:dashboard:abc";
const map = {
  "custom-group:Team": { file: "topics/team.md" },
  "custom-group:Sales": { file: "topics/sales.md" },
  ["session:" + sessionKey]: { files: ["topics/./team.md", "topics/plan.md"] },
  "10": { file: "topics/team.md" },
  "11": { file: "topics/plan.md" },
  "-20": { file: "topics/sales.md" },
};

function fixture(t, statusMessages) {
  const dir = mkdtempSync(join(tmpdir(), "topic-context-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, "topics"));
  const put = (file, content) => writeFileSync(join(dir, "topics", file), content);
  put("topic-map.json", JSON.stringify(map));
  for (const note of ["team", "plan", "sales"]) put(note + ".md", note.toUpperCase());
  const hooks = {}, posted = [], warnings = [];
  const ctx = { sessionKey, sessionId: "first", agentId: "main", workspaceDir: dir, runId: "one" };
  const state = { group: "Team", reads: 0, outcome: "posted" };
  const runtime = {
    agent: { session: { async getSessionEntryAsync({ sessionKey }) {
      state.reads++;
      return { category: state.group, sessionKey };
    } } },
    system: {
      async captureSessionGeneration(target) { return { ...target, sessionId: ctx.sessionId }; },
      async postSessionNotice(payload) { posted.push(payload); return { status: state.outcome }; },
    },
  };
  const register = () => plugin.register({
    pluginConfig: { statusMessages }, runtime, logger: { warn: (msg) => warnings.push(msg) },
    on: (name, fn) => { hooks[name] = fn; },
  });
  register();
  const prompt = () => hooks.before_prompt_build({}, ctx);
  const finish = (success = true) => hooks.agent_end?.({ success, runId: ctx.runId }, ctx);
  const turn = async () => { const result = await prompt(); await finish(); return result; };
  return { ctx, state, posted, put, runtime, register, prompt, finish, turn, warnings };
}

test("first prompt appends group then chat, deduplicates paths and rereads notes", async (t) => {
  const f = fixture(t);
  const first = await f.prompt();
  assert.deepEqual(Object.keys(first), ["appendSystemContext"]);
  assert.match(first.appendSystemContext, /TEAM[\s\S]*PLAN/);
  assert.equal(first.appendSystemContext.match(/TEAM/g).length, 1);
  assert.equal(f.posted.length, 1);
  assert.equal(f.posted[0].notice.viewVersion, 1);
  await f.finish();
  f.register();
  assert.deepEqual(await f.turn(), first);
  f.put("plan.md", "CHANGED");
  assert.match((await f.turn()).appendSystemContext, /CHANGED/);
  assert.equal(f.posted.length, 1);
  assert.equal(f.state.reads, 3);
  assert.equal(f.posted[0].deliver, undefined);
  assert.equal(f.posted[0].systemEvent, undefined);
  assert.match(f.posted[0].notice.text, /team.md[\s\S]*plan.md/);
});

test("moving, removing, restoring a group and resetting each change the notice once", async (t) => {
  const f = fixture(t);
  f.ctx.sessionKey = "agent:main:dashboard:other";
  await f.turn();
  f.state.group = "Sales";
  const moved = await f.turn();
  assert.match(moved.appendSystemContext, /SALES/);
  assert.doesNotMatch(moved.appendSystemContext, /TEAM|PLAN/);
  f.state.group = null;
  assert.equal(await f.turn(), undefined);
  await f.turn();
  f.state.group = "Team";
  await f.turn();
  f.ctx.sessionId = "second";
  await f.turn();
  assert.equal(f.posted.length, 5);
  assert.equal(new Set(f.posted.map((n) => n.idempotencyKey)).size, 5);
});

test("unmapped groups and unrelated session types get no inherited notes", async (t) => {
  const f = fixture(t);
  f.state.group = "team";
  f.ctx.sessionKey = "agent:main:dashboard:other";
  assert.equal(await f.turn(), undefined);
  f.state.group = "Team";
  f.ctx.sessionKey = "agent:main:subagent:abc";
  assert.equal(await f.turn(), undefined);
  assert.equal(f.posted.length, 0);
});

test("chat-only notes work without group membership and follow the chat", async (t) => {
  const f = fixture(t, "off");
  f.state.group = null;
  assert.match((await f.turn()).appendSystemContext, /PLAN/);
  f.state.group = "Sales";
  assert.match((await f.turn()).appendSystemContext, /SALES[\s\S]*PLAN/);
  assert.equal(f.posted.length, 0);
});

test("Discord threads and Telegram topics keep native mappings even when grouped", async (t) => {
  const f = fixture(t, "off");
  f.state.group = "Sales";
  f.ctx.sessionEntry = { category: "Sales" };
  f.ctx.sessionKey = "agent:main:discord:channel:10:thread:11";
  const thread = (await f.turn()).appendSystemContext;
  assert.match(thread, /TEAM[\s\S]*PLAN/);
  assert.doesNotMatch(thread, /SALES/);
  f.ctx.sessionKey = "agent:main:telegram:group:-20:topic:11";
  const topic = (await f.turn()).appendSystemContext;
  assert.match(topic, /PLAN/);
  assert.doesNotMatch(topic, /SALES/);
  f.ctx.sessionKey = "agent:main:telegram:group:-20";
  assert.match((await f.turn()).appendSystemContext, /SALES/);
  assert.equal(f.state.reads, 0);
});

test("a stopped turn keeps the loading notice without repeating it on retry", async (t) => {
  const f = fixture(t);
  await f.prompt();
  assert.equal(f.posted.length, 1);
  await f.finish(false);
  await f.turn();
  assert.equal(f.posted.length, 1);
});

test("failed writes retry and stale generations skip", async (t) => {
  const f = fixture(t);
  for (const outcome of ["failed", "skipped", "posted", "posted"]) {
    f.state.outcome = outcome;
    await f.turn();
  }
  assert.equal(f.posted.length, 3);
  assert.equal(new Set(f.posted.map((n) => n.idempotencyKey)).size, 1);
});

test("a stalled notice cannot consume the entire prompt hook timeout", async (t) => {
  const f = fixture(t);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  f.runtime.system.postSessionNotice = () => new Promise(() => {});
  const prompt = f.prompt();
  await new Promise((resolve) => setImmediate(resolve));
  t.mock.timers.tick(2000);
  assert.match((await prompt).appendSystemContext, /TEAM/);
  assert.equal(f.warnings.length, 1);
});

test("notification failures and missing run identifiers do not block prompts", async (t) => {
  const f = fixture(t);
  const capture = f.runtime.system.captureSessionGeneration;
  f.runtime.system.captureSessionGeneration = () => { throw Error("unavailable"); };
  assert.match((await f.turn()).appendSystemContext, /TEAM/);
  f.runtime.system.captureSessionGeneration = capture;
  const post = f.runtime.system.postSessionNotice;
  f.runtime.system.postSessionNotice = async () => { throw Error("unavailable"); };
  assert.match((await f.turn()).appendSystemContext, /TEAM/);
  f.runtime.system.postSessionNotice = post;
  f.ctx.runId = undefined;
  await f.prompt(); f.ctx.runId = "assigned-later"; await f.finish();
  assert.equal(f.posted.length, 1);
});
