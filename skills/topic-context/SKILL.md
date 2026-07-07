---
name: topic-context
description: Use when connecting, inspecting, or editing OpenClaw topic/channel context: topic markdown files, topic-map.json, Telegram groups/topics, or Discord channels/threads.
---

# Topic Context

Use this when the user asks to connect, inspect, or update OpenClaw topic/channel context.

The `topic-context` plugin injects mapped Markdown files into agent turns based on the current Telegram topic or Discord channel/thread.

## Files

- Topic files live under `topics/*.md` and contain the durable context for a theme or conversation area.
- Mappings live in `topics/topic-map.json`.
- Shared topic storage is usually `~/.openclaw/topics/`, often symlinked into workspaces as `topics/`.
- `topics/.state/` stores notice markers; leave it alone unless troubleshooting loaded-context notices.

## Mapping

Map an ID to one file:

```json
{
  "123456789": {
    "name": "Project context",
    "file": "topics/project.md"
  }
}
```

Map an ID to multiple ordered files:

```json
{
  "987654321": {
    "name": "Shared context",
    "files": ["topics/company.md", "topics/project.md"]
  }
}
```

Use `file` for one Markdown file and `files` for ordered multiple files.

## Telegram

The plugin supports Telegram groups and forum topics. For a plain Telegram group, map the chat id. For Telegram forum topics, map the topic id from session keys ending in `:topic:<topicId>`. The chat/group id belongs to routing; the topic map key is the topic id.

## Discord

The plugin supports Discord channels and threads.

- For a Discord channel, map the channel id.
- For a Discord thread, map the thread id when it needs extra thread-specific context.
- If a Discord thread belongs to a mapped parent channel, the plugin loads the parent-channel topic first and then the thread-specific topic, deduplicating repeated files.

## Editing guidance

Keep topic Markdown concise, self-contained, and focused on the actual work context.

As a minor hygiene rule, do not put the channel/thread/topic id or delivery details inside the topic Markdown unless the user explicitly asks to document them there. Put channel/thread/topic mappings in `topics/topic-map.json`; put schedules and delivery targets in cron/job configuration.
