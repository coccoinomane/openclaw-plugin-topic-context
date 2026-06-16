# OpenClaw Topic Context Plugin

Inject mapped topic/channel context files into OpenClaw agent turns without sending bootstrap-time status messages that can race with transcript creation.

The plugin is useful when one OpenClaw agent serves many Telegram topics or Discord channels/threads and each conversation needs a small, durable context file loaded automatically.

## Features

- Loads per-topic/per-channel Markdown context into the agent system prompt via `before_prompt_build`.
- Supports Telegram forum topics.
- Supports Discord channels and threads.
- For Discord threads, loads parent-channel context first and thread-specific context second when both are mapped.
- Supports one file (`file`) or ordered multiple files (`files`) per topic map entry.
- Deduplicates files when parent and thread mappings overlap.
- Sends optional status notices with direct Telegram/Discord APIs after the normal outbound message is sent, keeping notices out of the agent transcript.
- Clears the per-topic notice marker on `/new` or `/reset` via `before_reset`.

## Why status notices are deferred

The old hook-style approach sent feedback during bootstrap. On Discord threads this could modify delivery/session state while the first prompt was still being built, causing races such as session-file-change errors.

This plugin separates the two phases:

1. `before_prompt_build` injects context only.
2. `message_sent` sends feedback notices directly through the provider API after the normal reply has left the transcript-critical path.

Because notices are sent by the plugin runtime rather than by the agent through the `message` tool, they do not become assistant turns in the transcript.

## Installation

Copy this directory somewhere OpenClaw can load plugins from, then add the path to your OpenClaw config:

```json
{
  "plugins": {
    "load": {
      "paths": [
        "/path/to/openclaw-plugin-topic-context"
      ]
    },
    "entries": {
      "topic-context": {
        "enabled": true,
        "config": {
          "statusMessages": "after_message_sent"
        }
      }
    }
  }
}
```

Restart OpenClaw after adding a new plugin path.

## Configuration

Plugin config lives under `plugins.entries.topic-context.config`.

```json
{
  "statusMessages": "after_message_sent",
  "loadedMessageTemplate": "📂 Context loaded: \"{name}\" ({file})",
  "workspaceDir": "/path/to/openclaw/workspace"
}
```

Options:

- `workspaceDir` optional string. Directory containing `topics/topic-map.json`. Defaults to the active agent workspace when available, then `~/.openclaw/workspace`.
- `statusMessages` optional string:
  - `after_message_sent` default. Send feedback notices after the normal outbound reply is sent.
  - `off`. Do not send feedback notices.
- `loadedMessageTemplate` optional string. Template for successful context-load notices.
  - Default: `📂 Context loaded: "{name}" ({file})`
  - Placeholders: `{name}`, `{file}`, `{path}`

All default messages are in English. Override `loadedMessageTemplate` if you want localized feedback, for example:

```json
{
  "loadedMessageTemplate": "📂 Contesto caricato: \"{name}\" ({file})"
}
```

## Topic map

Create `topics/topic-map.json` in the workspace.

```json
{
  "5": {
    "name": "Product",
    "file": "topics/product.md"
  },
  "10": {
    "name": "Engineering",
    "files": [
      "topics/company.md",
      "topics/engineering.md"
    ]
  },
  "1482791553054277662": {
    "name": "Discord channel",
    "file": "topics/discord-channel.md"
  }
}
```

Keys can be:

- Telegram topic ids.
- Discord channel ids.
- Discord thread ids.

Entries:

- `name` optional display name used in feedback notices.
- `file` single context file path, relative to `workspaceDir` unless absolute.
- `files` ordered list of context files.

Topics/channels not present in the map are ignored silently.

## Discord thread behavior

For Discord threads the plugin tries to load both:

1. the parent channel mapping;
2. the thread mapping, if present and not identical.

Parent resolution tries:

- old-style session keys that include both parent and thread ids;
- Discord API `GET /channels/{threadId}` to read `parent_id`.

If only the parent channel is mapped, that mapping is reused for fresh thread sessions.

## Status notice markers

Feedback notices are shown only when a session/topic is considered new.

The plugin stores markers in:

```text
topics/.state/topic-<id>-session.txt
```

For Discord threads, the marker is sticky per thread/topic to avoid repeated notices when runtime session ids churn. `/new` and `/reset` clear the marker for the current topic via `before_reset`.

## Provider credentials

The plugin sends feedback notices directly through provider APIs.

### Discord

Token lookup order:

1. `channels.discord.accounts[accountId].botToken`
2. `channels.discord.accounts[accountId].token`
3. `channels.discord.accounts[accountId].tokenFile`
4. `channels.discord.botToken`
5. `channels.discord.token`
6. `channels.discord.tokenFile`
7. `DISCORD_BOT_TOKEN`

The Discord bot needs permission to post messages in the target channel/thread.

### Telegram

Token lookup order:

1. `channels.telegram.accounts[accountId].botToken`
2. `channels.telegram.accounts[accountId].tokenFile`
3. `channels.telegram.botToken`
4. `channels.telegram.tokenFile`
5. `TELEGRAM_BOT_TOKEN_<ACCOUNT_ID>`
6. `TELEGRAM_BOT_TOKEN` for the default account

The plugin respects `channels.telegram.accounts[accountId].apiRoot` or `channels.telegram.apiRoot` when configured.

## Troubleshooting

- Context is not injected:
  - Check that `topics/topic-map.json` exists in the resolved workspace directory.
  - Check that the current Discord/Telegram id is mapped.
  - Check that mapped files exist and are readable.
- Context is injected but no notice appears:
  - Ensure `statusMessages` is not `off`.
  - Ensure the bot token is available to the gateway process.
  - Ensure the bot can post in the Discord channel/thread or Telegram topic.
  - Remember notices appear only for new sessions/topics unless `/new` or `/reset` clears the marker.
- Discord thread inherits no parent context:
  - Ensure the Discord bot token is configured so the plugin can call `GET /channels/{threadId}`.
  - Alternatively map the thread id directly.

## Development checks

```bash
node --check index.js
python3 -m json.tool openclaw.plugin.json >/dev/null
```

For integration testing, create a temporary workspace with `topics/topic-map.json`, load the plugin, trigger `before_prompt_build`, then trigger `message_sent` with a Discord or Telegram target.
