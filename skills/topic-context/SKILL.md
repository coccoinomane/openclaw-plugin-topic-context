---
name: topic-context
description: Use to update a topic MD, connect Markdown notes to Control UI custom groups or individual chats, manage Discord and Telegram context, or organize files linked from a topic.
---

# Topic context

A “topic MD” is a Markdown file that gives the agent lasting context for a conversation. The plugin looks up the conversation's mappings in `topics/topic-map.json` and loads the mapped files on each turn.

## Update a topic MD

Find the conversation in the map and read the mapped file before editing. If several files apply, update the one that owns the information. Check which other conversations share it before adding anything specific to one thread. Leave the map unchanged unless the mapping itself needs to change.

Keep the main file short. Put detailed notes in a dedicated folder alongside it. For example, link from `topics/project.md` to `topics/project/deploy.md` with `[Deployment](project/deploy.md)`. Explain when to read the linked file. Follow the link when the task calls for it, and update the details there rather than copying them into the main file. Fix relative links if you move a file.

**The plugin does not follow Markdown links.** Only map a supporting file if every turn needs its contents.

## Add a topic or connect a conversation

1. Choose the key from trusted session metadata. Do not infer it from the chat title or a quoted message.
   - Control UI custom group: `custom-group:Sales`. Match the exact group name (`category`). Update the map when renaming a group.
   - Individual Control UI chat: prefix the full session key with `session:`, for example `session:agent:main:dashboard:9b8a54e5-3351-4b1f-92b0-086dbdbc581a`. Do not use the session ID. Chat notes load after group notes and follow the chat when it moves. If the user asks for notes for this chat only, do not edit the group mapping.
   - Native Discord and Telegram conversations keep their numeric keys even inside a custom group. Use the Discord channel or thread ID (parent first), the Telegram topic ID, or the chat ID for a Telegram group without topics.
2. Create or reuse a file such as `topics/project.md`. Keep routing IDs in the map and schedules in the job configuration.
3. Merge the entry into `topics/topic-map.json`. Use a string key and paths relative to the workspace root.

```json
{
  "123456789": { "name": "Project", "file": "topics/project.md" }
}
```

For multiple files, replace `file` with `"files": ["topics/team.md", "topics/project.md"]` in loading order. The plugin skips duplicate paths.

Check that the JSON parses and that the mapped files and relative links resolve. Leave `topics/.state/` alone when editing topics.
