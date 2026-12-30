# Topic Context setup

[Try the web UI example first](../README.md#try-it-in-a-new-chat), or configure the plugin by hand. Both methods use the same files.

## Connect groups and chats

Create `topics/car.md` in the agent's workspace:

```markdown
# Car

Last service: 45,000 km. Service interval: 15,000 km.
Current mileage: 60,500 km.
I usually take the car to Oak Street Motors on Friday mornings.
```

Create `topics/topic-map.json` or merge the entries you need into the existing map. The first entry below is enough for the README example. The other entries show how to add a repair estimate to one chat and share the car notes with Discord and Telegram.

```json
{
  "custom-group:Car": { "file": "topics/car.md" },
  "session:agent:main:dashboard:9b8a54e5-3351-4b1f-92b0-086dbdbc581a": {
    "name": "Repair estimate",
    "file": "topics/repair-estimate.md"
  },
  "123456789012345678": { "name": "Car", "file": "topics/car.md" },
  "42": { "name": "Car", "file": "topics/car.md" }
}
```

Replace the sample IDs and create any extra files you reference. Check who can read each conversation before sharing a file.

- **Web UI group:** Use `custom-group:` followed by the exact group name, including case. If you rename the group, update the key too.
- **Web UI chat:** Use `session:` followed by the full session key, not the title or session ID. If you don't know the key, ask OpenClaw to link the file to the current chat using the [bundled skill](../skills/topic-context/SKILL.md).
- **Discord:** Use the channel or thread ID. Threads load the parent channel's notes first, then their own.
- **Telegram:** Use the topic ID for a forum topic or the chat ID for a group without topics. Topic IDs can repeat across groups. The map uses only the topic number, so two topics with the same ID cannot have separate notes.

A web chat loads group notes first, then its own notes. Moving a chat changes the group notes on its next turn without erasing its history. Discord and Telegram conversations still use their native IDs even when you file them under a custom group in the web UI.

## Load more than one file

Use `files` instead of `file` to combine a shared report format with a client brief:

```json
{
  "custom-group:Maple Street Bakery": {
    "files": ["topics/weekly-update.md", "topics/maple-street-bakery.md"]
  }
}
```

Paths start at the workspace root. The plugin reads files in order, skips duplicate paths and doesn't follow Markdown links. You can edit the files or the map without restarting the Gateway.

## Install from a local checkout

For development, clone the repository on the Gateway machine and link the checkout instead of installing from GitHub:

```bash
git clone https://github.com/coccoinomane/openclaw-plugin-topic-context.git
openclaw plugins install --link ./openclaw-plugin-topic-context
```

Review the requested permissions. If you manage plugin paths manually, merge these settings into your existing OpenClaw configuration instead of linking the checkout. Use an absolute path and preserve other plugin entries.

```json
{
  "plugins": {
    "load": { "paths": ["/path/to/openclaw-plugin-topic-context"] },
    "entries": { "topic-context": { "enabled": true } }
  }
}
```

After adding the path manually, restart the Gateway if OpenClaw requests it.

## Settings and troubleshooting

Set these options under `plugins.entries.topic-context.config`. All are optional.

- `workspaceDir` points to the directory containing `topics/topic-map.json`. By default the plugin uses the active agent's workspace.
- `statusMessages` defaults to `after_message_sent`. Discord and Telegram get a notice for each file after the first reply. In the web UI, the plugin posts one combined notice before the model replies whenever the attached files change, including when you remove the last file. The notice stays in the chat if you stop the turn. Set it to `off` to keep loading notes silently.
- `loadedMessageTemplate` controls the notice text. The default is `📂 Context loaded: "{name}" ({file})`. You can also use `{path}` for the full file path.

**Missing context?** Check that the group name, session key or numeric ID matches the conversation, the map is valid JSON and the agent can read the files. For Telegram groups with topics enabled, use the topic ID, not the group's chat ID. Topic IDs can repeat across groups, so check the map before reusing a key.

**Missing notice?** The plugin reads the files on every turn but doesn't repeat the notice every time. Check that notices are enabled and the bot can post in the conversation. On Discord and Telegram, notices go directly to the provider. In the web UI, the plugin uses OpenClaw's session notices. These stay in the transcript but do not enter the model's context. The host must support session notices and the workspace must allow marker files in `topics/.state/`.

**Prompt caching.** Notes are appended to the system instructions on every turn, before the conversation history. Editing a note leaves the earlier instructions unchanged. Actual cache reuse depends on the model provider.

<details>
<summary>Bot credentials for notices</summary>

### Discord

Token lookup order:

1. `channels.discord.accounts[accountId].botToken`
2. `channels.discord.accounts[accountId].token`
3. `channels.discord.accounts[accountId].tokenFile`
4. `channels.discord.botToken`
5. `channels.discord.token`
6. `channels.discord.tokenFile`
7. `DISCORD_BOT_TOKEN`

The Discord bot needs permission to post messages in the target channel.

### Telegram

Token lookup order:

1. `channels.telegram.accounts[accountId].botToken`
2. `channels.telegram.accounts[accountId].tokenFile`
3. `channels.telegram.botToken`
4. `channels.telegram.tokenFile`
5. `TELEGRAM_BOT_TOKEN_<ACCOUNT_ID>`
6. `TELEGRAM_BOT_TOKEN` for the default account

The plugin respects `channels.telegram.accounts[accountId].apiRoot` or `channels.telegram.apiRoot` when configured.

</details>

## Development

```bash
node --check index.js
python3 -m json.tool openclaw.plugin.json >/dev/null
node --test
```
