# Topic Context for OpenClaw

Topic Context loads Markdown notes for Control UI custom groups and chats, Discord channels and threads, and Telegram conversations. The same OpenClaw agent can help you plan a family trip or prepare for a client meeting without you having to explain the background every time you switch conversations.

In `#car`, for example, you could ask **“Check whether my car is due for a service. If it is, book a Friday morning appointment with my usual mechanic.”** OpenClaw gets the mileage, service history and garage details from your notes. With access to your calendar and email, it can find a free morning and contact the garage.

## Use a custom group or a single chat

In the Control UI, create a custom group named **Sales**. Put shared notes in `topics/sales.md` and add the first entry below to `topics/topic-map.json`. The second entry adds a brief for just one chat. Replace the sample session key with the full key from OpenClaw, not the chat title or session ID.

```json
{
  "custom-group:Sales": { "file": "topics/sales.md" },
  "session:agent:main:dashboard:9b8a54e5-3351-4b1f-92b0-086dbdbc581a": {
    "name": "Proposal",
    "file": "topics/proposal.md"
  }
}
```

The plugin reads the current group on each turn. The name must match exactly, including case. If you rename the group, update the key in the map. Group notes load first, followed by chat notes. A file listed twice loads once. Moving the chat changes the group notes on its next turn. Its own notes stay attached even outside a group. Moving a chat does not erase its history.

Only dashboard sessions use these two key formats. A Discord thread filed under **Sales** still uses its Discord parent and thread mappings. To share notes across channels, point the entries at the same file. Check who can read each conversation before sharing a file.

## How to organize your conversations

You might set up a Discord server with `#family`, `#work`, `#cycling` and `#car`. In `#cycling`, a request for a Sunday route can take into account where you live, how far you usually ride and which roads you avoid.

On Telegram, enable topics in a group and give each recurring subject its own space. Your *Weekend plans* notes might include the kids’ ages and how far you’re willing to drive for a day out.

If you work with several clients, give each one a channel or topic. Ask **“Can you draft the Friday update?”** in any of them and OpenClaw has the right contacts, deadlines and decisions for that client.

## Try it with one conversation

The plugin reads the Markdown files you choose on every message, even in a fresh session. It doesn’t build them from chat history. In a shared conversation, include only details you’re comfortable sharing with everyone there.

Once you’ve [installed the plugin](#installation), you can ask OpenClaw to set things up using the bundled [topic-context skill](skills/topic-context/SKILL.md):

> Connect this channel to a new car note. My last service was at 45,000 km. I book a service every 15,000 km and the car is now at 60,500 km. My usual garage is Oak Street Motors.

If you prefer to set it up yourself, create `topics/car.md` in your agent’s workspace:

```markdown
# Car

Last service at 45,000 km. Service interval of 15,000 km.
Current mileage is 60,500 km. I prefer Friday mornings.
My garage is Oak Street Motors (service@example.com).
```

Create `topics/topic-map.json` or add an entry to your existing map. Replace the example ID with your Discord channel ID or your Telegram forum topic ID. Keep the quotes around the ID.

```json
{
  "123456789012345678": { "name": "Car", "file": "topics/car.md" }
}
```

Ask “How far past my service interval am I?” in that conversation. The answer should be **500 km**. Change the mileage in the note to 61,000 km and ask again. OpenClaw should now say **1,000 km**. You don’t need to restart the Gateway.

## Use the same report format for different clients

Suppose you send a short report every Friday. Put your usual format in `topics/weekly-update.md` and the latest Acme decisions in `topics/acme.md`. To use both in Telegram topic `42`, add this entry to your map:

```json
{
  "42": {
    "name": "Acme",
    "files": ["topics/weekly-update.md", "topics/acme.md"]
  }
}
```

For the next client, reuse the report format and point the second file at that client’s notes. If you change the format, edit the shared file and both clients’ next reports will use it.

Use `file` for one note or `files` for several, in reading order. Relative paths start at the workspace root. Keep longer material in a folder such as `topics/acme/` and link to it from the main note. The plugin only loads mapped files automatically. It leaves unmapped conversations alone.

## Installation

Start with an OpenClaw agent that answers in the Control UI, Discord or Telegram. Clone the plugin on the machine running the Gateway:

```bash
git clone https://github.com/coccoinomane/openclaw-plugin-topic-context.git
```

Merge the following into your OpenClaw configuration. Use the absolute path to the checkout and keep any existing plugin paths and entries.

```json
{
  "plugins": {
    "load": { "paths": ["/path/to/openclaw-plugin-topic-context"] },
    "entries": { "topic-context": { "enabled": true } }
  }
}
```

Restart the Gateway after adding the plugin path. Then [connect your first conversation](#try-it-with-one-conversation).

## Settings and troubleshooting

Set these options under `plugins.entries.topic-context.config`. All are optional.

- `workspaceDir` points to the directory containing `topics/topic-map.json`. By default the plugin uses the active agent’s workspace.
- `statusMessages` defaults to `after_message_sent`. Discord and Telegram get a notice for each file after the first reply. In the Control UI, the plugin posts one combined notice before the model replies whenever the attached files change, including when you remove the last file. The notice stays in the chat if you stop the turn. Set it to `off` to keep loading notes silently.
- `loadedMessageTemplate` controls the notice text. The default is `📂 Context loaded: "{name}" ({file})`. You can also use `{path}` for the full file path.

**Missing context?** Check that the ID matches the conversation, the map is valid JSON and the agent can read the files. For Telegram groups with topics enabled, use the topic ID, not the group’s chat ID. Topic IDs can repeat across groups, so check the map before reusing a key.

**Missing notice?** The plugin reads the files on every turn but doesn’t repeat the notice every time. Check that notices are enabled and the bot can post in the conversation. On Discord and Telegram, notices go directly to the provider. In the Control UI, the plugin uses OpenClaw's session notices. These stay in the transcript but do not enter the model's context. The host must support session notices and the workspace must allow marker files in `topics/.state/`.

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
