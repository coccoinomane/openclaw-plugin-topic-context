import test from "node:test";
import assert from "node:assert/strict";
import { selectQueuedSessionKeys } from "../notice-correlation.js";

function pending(entries) {
  return new Map(entries.map(([key, values]) => [key, new Set(values)]));
}

test("exact hook session wins over shared channel mappings", () => {
  const result = selectQueuedSessionKeys({
    directSessionKey: "agent:main:telegram:group:-100:topic:10",
    targetKeys: ["telegram:default:chat:-100"],
    pendingByTarget: pending([["telegram:default:chat:-100", ["topic-5", "topic-10"]]]),
  });
  assert.deepEqual(result, ["agent:main:telegram:group:-100:topic:10"]);
});

test("an exact topic target flushes only its topic", () => {
  const result = selectQueuedSessionKeys({
    targetKeys: ["telegram:default:chat:-100:topic:10", "telegram:default:chat:-100"],
    pendingByTarget: pending([
      ["telegram:default:chat:-100:topic:10", ["topic-10"]],
      ["telegram:default:chat:-100", ["topic-5", "topic-10"]],
    ]),
  });
  assert.deepEqual(result, ["topic-10"]);
});

test("ambiguous channel or thread targets do not flush unrelated sessions", () => {
  assert.deepEqual(selectQueuedSessionKeys({
    targetKeys: ["telegram:default:chat:-100"],
    pendingByTarget: pending([["telegram:default:chat:-100", ["topic-5", "topic-10"]]]),
  }), []);
  assert.deepEqual(selectQueuedSessionKeys({
    targetKeys: ["discord:default:channel:123:thread:456"],
    pendingByTarget: pending([["discord:default:channel:123:thread:456", ["thread-a", "thread-b"]]]),
  }), []);
});

test("repeated notices for one topic remain isolated from another topic", () => {
  const map = pending([
    ["telegram:default:chat:-100:topic:10", ["topic-10"]],
    ["telegram:default:chat:-100:topic:20", ["topic-20"]],
  ]);
  assert.deepEqual(selectQueuedSessionKeys({
    targetKeys: ["telegram:default:chat:-100:topic:20"], pendingByTarget: map,
  }), ["topic-20"]);
  assert.deepEqual(selectQueuedSessionKeys({
    targetKeys: ["telegram:default:chat:-100:topic:10"], pendingByTarget: map,
  }), ["topic-10"]);
});
