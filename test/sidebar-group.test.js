import test from "node:test";
import assert from "node:assert/strict";
import { dashboardEntries } from "../dashboard.js";

const parent = "agent:main:dashboard:parent";
const child = "agent:main:dashboard:child";
const root = "agent:main:dashboard:root";
const map = {
  "custom-group:Team": { file: "group.md" },
  ["session:" + parent]: { file: "private.md" },
  ["session:" + child]: { file: "child.md" },
};

async function lookup(sessionEntry, entries) {
  const reads = [];
  const session = { async getSessionEntryAsync({ sessionKey }) {
    reads.push(sessionKey);
    return entries[sessionKey];
  } };
  const api = { runtime: { agent: { session } }, logger: console };
  const result = await dashboardEntries(api, { sessionKey: child, sessionEntry }, map);
  return { files: result.map(r => r.file), reads };
}

test("follow sidebar ancestry without inheriting a parent's direct notes", async () => {
  const entries = { [parent]: { $sidebarParentKey: root }, [root]: { category: "Team" } };
  assert.deepEqual(await lookup({ $sidebarParentKey: parent }, entries), {
    files: ["group.md", "child.md"], reads: [parent, root],
  });
  entries[parent].category = "Unmapped";
  assert.deepEqual(await lookup({ $sidebarParentKey: parent }, entries), { files: ["child.md"], reads: [parent] });
});

test("respect roots, hidden parents, explicit groups and agent boundaries", async () => {
  for (const entry of [
    { sidebarRoot: true, parentSessionKey: parent },
    { sidebarParentHidden: true, $sidebarParentKey: parent },
    { $sidebarParentKey: "agent:other:dashboard:parent" },
    { $sidebarParentKey: "agent:main:discord:channel:1" },
    { category: "Other", $sidebarParentKey: parent },
  ]) assert.deepEqual(await lookup(entry, {}), { files: ["child.md"], reads: [] });
});

test("missing parents and cycles preserve direct notes", async () => {
  for (const entries of [{}, { [parent]: { parentSessionKey: child } }]) {
    assert.deepEqual(await lookup({ sidebarParentKey: parent }, entries), { files: ["child.md"], reads: [parent] });
  }
});
