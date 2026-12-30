---
name: topic-context
description: Use when someone asks to update a topic MD, add or inspect Telegram or Discord context, link a channel or thread to Markdown, edit topics/topic-map.json, or organize files linked from a topic.
---

# Topic context

A “topic MD” is a Markdown file that gives the agent lasting context for a conversation. The plugin looks up the conversation ID in `topics/topic-map.json` and loads the mapped files on each turn.

## Update a topic MD

Find the conversation in the map and read the mapped file before editing. If several files apply, update the one that owns the information. Check which other conversations share it before adding anything specific to one thread. Leave the map unchanged unless the mapping itself needs to change.

Keep the main file short. Put detailed notes in a dedicated folder alongside it. For example, link from `topics/project.md` to `topics/project/deploy.md` with `[Deployment](project/deploy.md)`. Explain when to read the linked file. Follow the link when the task calls for it, and update the details there rather than copying them into the main file. Fix relative links if you move a file.

**The plugin does not follow Markdown links.** Only map a supporting file if every turn needs its contents.

## Add a topic or connect a conversation

1. Get the ID from the conversation metadata. For Telegram, use the forum topic ID or, for a group without topics, the chat ID. For Discord, use the channel ID or thread ID. Threads inherit mapped parent context first, so map the thread only for additional context.
2. Create or reuse a file such as `topics/project.md`. Keep routing IDs in the map and schedules in the job configuration.
3. Merge the entry into `topics/topic-map.json`. Use a string key and paths relative to the workspace root.

```json
{
  "123456789": { "name": "Project", "file": "topics/project.md" }
}
```

For multiple files, replace `file` with `"files": ["topics/team.md", "topics/project.md"]` in loading order. The plugin skips duplicate paths.

Check that the JSON parses and that the mapped files and relative links resolve. Leave `topics/.state/` alone when editing topics.
