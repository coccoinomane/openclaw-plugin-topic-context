# Topic Context for OpenClaw

Topic Context loads the Markdown notes you choose for each custom group or chat in OpenClaw's built-in web UI. You can start a fresh chat with the same agent without having to explain the background all over again.

Say you're planning a road trip and can't remember when you last took the car in for a service. You talked about it with OpenClaw months ago, but which chat was it? Instead of tracking it down, open a new chat in **Car** and ask **“Is the car due for a service?”**

![The Chats sidebar shows Car and Family. OpenClaw loads topics/car.md and tells you the car is 500 km overdue for a service.](docs/car.svg)

## Why use topic notes instead of relying on memory alone?

- **You choose what OpenClaw already knows.** Topic Context loads your notes with every message. Even in a brand-new chat in **Car**, OpenClaw has the mileage and service interval without having to search old conversations.
- **You can update one note from different chats.** After the service, ask OpenClaw to record the date and mileage in the group's Markdown file. In a separate chat about winter tires, ask it to add the tire size to the same file.
- **Everyone knows where to ask.** Whether your team shares a Discord server or an OpenClaw instance, you can all ask “When is the draft due?” in the client's channel or group. OpenClaw has the same up-to-date brief no matter who asks.

## Try it in a new chat

On the machine running OpenClaw, install the plugin:

```bash
openclaw plugins install git:github.com/coccoinomane/openclaw-plugin-topic-context
```

In OpenClaw's [web UI](https://docs.openclaw.ai/web/control-ui) (Control UI), open the sidebar filters and choose **Group by → Custom groups**. Create a group called **Car**, start a chat in it and ask OpenClaw:

> Use the `topic-context` skill to create `topics/car.md` and link it to the Car group. My last service was at 45,000 km. The car needs a service every 15,000 km and the odometer now reads 60,500 km. I usually take it to Oak Street Motors on Friday mornings.

Now open a **second chat** in Car and ask **“Is the car due for a service?”** You should see a 📂 notice before the answer. The service was due at 60,000 km, so you're **500 km overdue**.

Change the mileage in the note to 61,000 km and ask again. This time you're **1,000 km overdue**. You could follow up with “Draft a message to my usual garage to book a slot next week.”

You don't need to restart OpenClaw. The plugin doesn't save details from chats automatically, so tell OpenClaw what to add to the note.

## How to organize your chats

In a **Family** group, you might keep the kids' ages and how far you're willing to drive for a day out. Attach a holiday itinerary to just one chat so it doesn't come up every time you ask for weekend ideas.

Nested Control UI chats use the nearest custom group in their sidebar ancestry. They load their own chat notes after the group notes. Notes attached only to a parent chat stay with that chat.

If you work with several clients, give each one a group. Ask **“Can you draft the Friday update?”** in any of them and OpenClaw can use that client's deadlines and decisions. You can share a report template across groups while keeping a separate brief for each client.

## Use the same notes on Discord and Telegram

You can link `topics/car.md` to a Discord channel or thread and a Telegram group or topic. Ask OpenClaw on Telegram to update the mileage in the note while you're at the garage. Your next chat in the Car group will use the new figure.

Only link notes you'd be comfortable sharing with everyone in the conversation.

[Setup guide: manual configuration, examples and troubleshooting](docs/setup.md)
