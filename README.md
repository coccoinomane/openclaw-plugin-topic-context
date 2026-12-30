# Topic Context for OpenClaw

Ask “What's due on Friday?” in a new chat. In **Acme**, OpenClaw tells you about the homepage draft. In **Northwind**, it reminds you about the sales forecast.

Topic Context loads the Markdown notes you choose for each custom group or chat in OpenClaw's built-in web UI. You can start a fresh chat with the same agent without repeating the brief.

![Example: a chat in the Acme group loads topics/acme.md before OpenClaw answers](docs/acme.svg)

## Try it in a new chat

On the machine running OpenClaw, install the plugin:

```bash
openclaw plugins install git:github.com/coccoinomane/openclaw-plugin-topic-context
```

In the [web UI](https://docs.openclaw.ai/web/control-ui) (Control UI), choose **Group by → Custom groups** in the sidebar filters. Create a group called **Acme** and ask OpenClaw:

> Use the `topic-context` skill to create `topics/acme.md` and link it to the Acme custom group. The homepage draft is due Friday. Maya reviews it before we send it.

Open a **second chat** in Acme and ask **“What's due on Friday, and who reviews it?”** Look for the 📂 notice before the answer. OpenClaw should name the homepage draft and Maya.

The plugin rereads the file on every turn. It doesn't automatically turn chat history into notes.

You can attach a second file to just one chat. If you move that chat, its file follows it. The new group's notes apply on your next message.

## Share notes across platforms

Link the same `topics/acme.md` to a Discord channel or thread and a Telegram group or topic. Edit the file once and every linked conversation gets the change on its next turn. Only link notes you would share with everyone in the conversation.

[Setup guide: manual configuration, examples and troubleshooting](docs/setup.md)
