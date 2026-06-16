import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { homedir } from "node:os";
import { definePluginEntry } from "openclaw/plugin-sdk/plugin-entry";

const PLUGIN_ID = "topic-context";
const DEFAULT_STATUS_MESSAGES = "after_message_sent";
const DEFAULT_LOADED_MESSAGE_TEMPLATE = "📂 Context loaded: \"{name}\" ({file})";
const DISCORD_THREAD_TYPES = new Set([10, 11, 12]);

const pendingNoticesBySession = new Map();
const pendingSessionKeysByNoticeTarget = new Map();
const parentIdCache = new Map();

function firstString(...values) {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }
  return null;
}

function normalizeAccountId(accountId) {
  const normalized = String(accountId || "").trim().toLowerCase();
  return normalized || "default";
}

function resolveHomePath(value) {
  const raw = String(value || "").trim();
  if (!raw) return raw;
  if (raw === "~") return homedir();
  if (raw.startsWith("~/")) return join(homedir(), raw.slice(2));
  return raw;
}

function resolveOpenClawHome() {
  return resolveHomePath(process.env.OPENCLAW_HOME || join(homedir(), ".openclaw"));
}

function resolveWorkspaceDir(api, ctx) {
  const configured = typeof api.pluginConfig?.workspaceDir === "string" ? api.pluginConfig.workspaceDir.trim() : "";
  if (configured) return resolve(resolveHomePath(configured));
  const fromCtx = typeof ctx?.workspaceDir === "string" && ctx.workspaceDir.trim() ? ctx.workspaceDir.trim() : "";
  if (fromCtx) return resolve(resolveHomePath(fromCtx));
  const fromConfig = typeof api.config?.workspace?.dir === "string" && api.config.workspace.dir.trim()
    ? api.config.workspace.dir.trim()
    : "";
  if (fromConfig) return resolve(resolveHomePath(fromConfig));
  return join(resolveOpenClawHome(), "workspace");
}

function extractTopicId(sessionKey) {
  const match = String(sessionKey || "").match(/:topic:(\d+)$/);
  return match ? match[1] : null;
}

function extractDiscordIds(sessionKey) {
  const raw = String(sessionKey || "");
  const threadMatch = raw.match(/:discord:channel:(\d+):thread:(\d+)$/);
  if (threadMatch) return { channelId: threadMatch[2], parentId: threadMatch[1], oldStyleThread: true };
  const channelMatch = raw.match(/:discord:channel:(\d+)$/);
  return channelMatch ? { channelId: channelMatch[1], parentId: null, oldStyleThread: false } : null;
}

function extractTelegramIds(sessionKey) {
  const raw = String(sessionKey || "");
  const groupMatch = raw.match(/:telegram:group:(-?\d+):/);
  const topicId = extractTopicId(raw);
  return groupMatch ? { groupId: groupMatch[1], topicId } : null;
}

function extractAgentId(sessionKey, ctx = {}) {
  if (typeof ctx.agentId === "string" && ctx.agentId.trim()) return ctx.agentId.trim();
  const match = String(sessionKey || "").match(/^agent:([^:]+):/);
  return match ? match[1] : "main";
}

function resolveSessionStorePath(cfg, agentId) {
  const safeAgentId = String(agentId || "main").trim().toLowerCase() || "main";
  const store = typeof cfg?.session?.store === "string" ? cfg.session.store.trim() : "";
  if (!store) return join(resolveOpenClawHome(), "agents", safeAgentId, "sessions", "sessions.json");
  return resolve(resolveHomePath(store.replaceAll("{agentId}", safeAgentId)));
}

function readSessionEntry(cfg, sessionKey, ctx = {}) {
  if (ctx?.sessionEntry && typeof ctx.sessionEntry === "object") return ctx.sessionEntry;
  const storePath = resolveSessionStorePath(cfg, extractAgentId(sessionKey, ctx));
  try {
    if (!existsSync(storePath)) return null;
    const store = JSON.parse(readFileSync(storePath, "utf8"));
    const entry = store?.[sessionKey];
    return entry && typeof entry === "object" ? entry : null;
  } catch (err) {
    console.error(`[${PLUGIN_ID}] failed to read session store for account resolution: ${String(err)}`);
    return null;
  }
}

function resolveAccountEntry(accounts, accountId) {
  if (!accounts || typeof accounts !== "object") return null;
  const normalized = normalizeAccountId(accountId);
  if (Object.hasOwn(accounts, accountId)) return accounts[accountId];
  const key = Object.keys(accounts).find((candidate) => normalizeAccountId(candidate) === normalized);
  return key ? accounts[key] : null;
}

function resolveChannelAccountId({ channel, cfg, ctx, sessionKey }) {
  const sessionEntry = readSessionEntry(cfg, sessionKey, ctx);
  const channelConfig = cfg?.channels?.[channel] || {};
  const accounts = channelConfig.accounts;
  const configuredDefault = firstString(channelConfig.defaultAccount);
  const accountFromContext = firstString(
    ctx?.accountId,
    ctx?.AccountId,
    ctx?.commandSource?.accountId,
    ctx?.metadata?.accountId,
    ctx?.origin?.accountId,
    ctx?.deliveryContext?.accountId,
    ctx?.sessionEntry?.deliveryContext?.accountId,
    ctx?.sessionEntry?.origin?.accountId,
    ctx?.sessionEntry?.lastAccountId,
    sessionEntry?.deliveryContext?.accountId,
    sessionEntry?.origin?.accountId,
    sessionEntry?.lastAccountId,
  );
  if (accountFromContext) return normalizeAccountId(accountFromContext);
  if (configuredDefault) return normalizeAccountId(configuredDefault);
  if (accounts && typeof accounts === "object") {
    if (Object.hasOwn(accounts, "default")) return "default";
    const firstAccount = Object.keys(accounts).find(Boolean);
    if (firstAccount) return normalizeAccountId(firstAccount);
  }
  return "default";
}

function resolveSecretValue(value) {
  if (!value) return null;
  if (typeof value === "string") {
    const raw = value.trim();
    if (!raw) return null;
    const envRef = raw.match(/^\$\{([A-Z][A-Z0-9_]*)\}$/) || raw.match(/^\$([A-Z][A-Z0-9_]*)$/);
    if (envRef) return process.env[envRef[1]]?.trim() || null;
    const legacyEnvRef = raw.match(/^(?:secretref-env:|__env__:)([A-Z][A-Z0-9_]*)$/);
    if (legacyEnvRef) return process.env[legacyEnvRef[1]]?.trim() || null;
    return raw;
  }
  if (typeof value === "object") {
    if (value.source === "env" && typeof value.id === "string") return process.env[value.id]?.trim() || null;
    if (value.source === "file" && typeof value.id === "string") {
      try {
        return readFileSync(resolveHomePath(value.id), "utf8").trim() || null;
      } catch {
        return null;
      }
    }
  }
  return null;
}

function resolveTokenFileValue(tokenFile) {
  const path = typeof tokenFile === "string" ? tokenFile.trim() : "";
  if (!path) return null;
  try {
    return readFileSync(resolveHomePath(path), "utf8").trim() || null;
  } catch {
    return null;
  }
}

function resolveTelegramBotToken(cfg, accountId) {
  const telegramCfg = cfg?.channels?.telegram || {};
  const account = resolveAccountEntry(telegramCfg.accounts, accountId) || {};
  const envSuffix = normalizeAccountId(accountId).replace(/[^a-z0-9]+/g, "_").toUpperCase();
  return (
    resolveSecretValue(account.botToken) ||
    resolveTokenFileValue(account.tokenFile) ||
    resolveSecretValue(telegramCfg.botToken) ||
    resolveTokenFileValue(telegramCfg.tokenFile) ||
    process.env[`TELEGRAM_BOT_TOKEN_${envSuffix}`]?.trim() ||
    (normalizeAccountId(accountId) === "default" ? process.env.TELEGRAM_BOT_TOKEN?.trim() : null) ||
    null
  );
}

function resolveDiscordBotToken(cfg, accountId) {
  const discordCfg = cfg?.channels?.discord || {};
  const account = resolveAccountEntry(discordCfg.accounts, accountId) || {};
  return (
    resolveSecretValue(account.botToken) ||
    resolveSecretValue(account.token) ||
    resolveTokenFileValue(account.tokenFile) ||
    resolveSecretValue(discordCfg.botToken) ||
    resolveSecretValue(discordCfg.token) ||
    resolveTokenFileValue(discordCfg.tokenFile) ||
    process.env.DISCORD_BOT_TOKEN?.trim() ||
    null
  );
}

function buildTelegramApiRoot(cfg, accountId) {
  const telegramCfg = cfg?.channels?.telegram || {};
  const account = resolveAccountEntry(telegramCfg.accounts, accountId) || {};
  return String(account.apiRoot || telegramCfg.apiRoot || "https://api.telegram.org").replace(/\/+$/, "");
}

async function sendTelegramMessage({ cfg, accountId, chatId, threadId, message }) {
  const token = resolveTelegramBotToken(cfg, accountId);
  if (!token) throw new Error(`Telegram bot token not found for account "${accountId}"`);
  const body = { chat_id: chatId, text: message, disable_notification: true };
  if (threadId) body.message_thread_id = Number(threadId);
  const res = await fetch(`${buildTelegramApiRoot(cfg, accountId)}/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Telegram sendMessage returned ${res.status}${text ? `: ${text.slice(0, 300)}` : ""}`);
  }
}

async function sendDiscordMessage({ cfg, accountId, channelId, message }) {
  const token = resolveDiscordBotToken(cfg, accountId);
  if (!token) throw new Error(`Discord bot token not found for account "${accountId}"`);
  const res = await fetch(`https://discord.com/api/v10/channels/${channelId}/messages`, {
    method: "POST",
    headers: { authorization: `Bot ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ content: message, allowed_mentions: { parse: [] }, flags: 4096 }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Discord message create returned ${res.status}${text ? `: ${text.slice(0, 300)}` : ""}`);
  }
}

async function fetchDiscordParentId(channelId, cfg, accountId) {
  const cacheKey = `${normalizeAccountId(accountId)}:${channelId}`;
  if (parentIdCache.has(cacheKey)) return parentIdCache.get(cacheKey);
  try {
    const token = resolveDiscordBotToken(cfg, accountId);
    if (!token) return null;
    const res = await fetch(`https://discord.com/api/v10/channels/${channelId}`, {
      headers: { authorization: `Bot ${token}` },
    });
    if (!res.ok) return null;
    const data = await res.json();
    const parentId = DISCORD_THREAD_TYPES.has(data?.type) && data?.parent_id ? String(data.parent_id) : null;
    parentIdCache.set(cacheKey, parentId);
    return parentId;
  } catch {
    return null;
  }
}

function getSessionMarkerPath(workspaceDir, topicId) {
  return join(workspaceDir, "topics", ".state", `topic-${topicId}-session.txt`);
}

function clearSessionMarker(workspaceDir, topicId) {
  try {
    const markerPath = getSessionMarkerPath(workspaceDir, topicId);
    if (existsSync(markerPath)) unlinkSync(markerPath);
  } catch {}
}

function normalizeEntryFiles(entry) {
  if (!entry || typeof entry !== "object") return [];
  const rawFiles = Array.isArray(entry.files) ? entry.files : Array.isArray(entry.file) ? entry.file : entry.file ? [entry.file] : [];
  return rawFiles.filter((file) => typeof file === "string").map((file) => file.trim()).filter(Boolean);
}

function entryFileKey(entry) {
  return normalizeEntryFiles(entry).join("\0");
}

function getEntryName(entry, fallback = "topic") {
  return typeof entry?.name === "string" && entry.name.trim().length > 0 ? entry.name.trim() : fallback;
}

function isNewSession(workspaceDir, topicId, sessionId, options = {}) {
  const markerPath = getSessionMarkerPath(workspaceDir, topicId);
  if (options.stickyPerTopic) {
    try {
      return !existsSync(markerPath);
    } finally {
      try {
        mkdirSync(join(workspaceDir, "topics", ".state"), { recursive: true });
        writeFileSync(markerPath, sessionId || "thread", "utf8");
      } catch {}
    }
  }

  if (!sessionId) return true;
  let lastSessionId = null;
  try {
    if (existsSync(markerPath)) lastSessionId = readFileSync(markerPath, "utf8").trim();
  } catch {}
  const isNew = lastSessionId !== sessionId;
  try {
    mkdirSync(join(workspaceDir, "topics", ".state"), { recursive: true });
    writeFileSync(markerPath, sessionId, "utf8");
  } catch {}
  return isNew;
}

function readTopicMap(workspaceDir) {
  const mapPath = join(workspaceDir, "topics", "topic-map.json");
  if (!existsSync(mapPath)) return { missing: true, map: null, error: null };
  try {
    return { missing: false, map: JSON.parse(readFileSync(mapPath, "utf8")), error: null };
  } catch (err) {
    return { missing: false, map: null, error: err };
  }
}

async function resolveEntriesToInject({ topicMap, lookupId, sessionKey, discord, cfg, accountId }) {
  if (discord) {
    const directEntry = topicMap[lookupId];
    let parentEntry = null;
    if (discord.parentId) parentEntry = topicMap[discord.parentId];
    if (!parentEntry) {
      const parentId = await fetchDiscordParentId(lookupId, cfg, accountId);
      if (parentId) {
        discord.parentId = parentId;
        parentEntry = topicMap[parentId];
      }
    }
    if (!parentEntry) {
      const parentMatch = String(sessionKey || "").match(/:discord:channel:(\d+):thread:\d+$/);
      if (parentMatch) parentEntry = topicMap[parentMatch[1]];
    }
    const entries = [];
    if (parentEntry) entries.push(parentEntry);
    if (directEntry && (!parentEntry || entryFileKey(directEntry) !== entryFileKey(parentEntry))) entries.push(directEntry);
    return { entries, isDiscordThread: Boolean(discord.parentId) };
  }
  const entry = topicMap[lookupId];
  return { entries: entry ? [entry] : [], isDiscordThread: false };
}

function buildContextBlock(loadedEntries) {
  const sections = [
    "# Topic / Channel Context",
    "The following context files are attached to the current chat topic/channel/thread. Treat them as project context for this conversation.",
  ];
  for (const entry of loadedEntries) {
    for (const file of entry.files) {
      sections.push(`## ${file.path}`);
      sections.push(file.content.trimEnd());
    }
  }
  return sections.join("\n\n").trim();
}

function queueNotices(sessionKey, notices) {
  if (!sessionKey || notices.length === 0) return;
  const previous = pendingNoticesBySession.get(sessionKey) || [];
  pendingNoticesBySession.set(sessionKey, [...previous, ...notices]);
}

function getStatusMode(api) {
  const value = typeof api.pluginConfig?.statusMessages === "string" ? api.pluginConfig.statusMessages : DEFAULT_STATUS_MESSAGES;
  return value === "off" ? "off" : DEFAULT_STATUS_MESSAGES;
}

function getLoadedMessageTemplate(api) {
  const configured = typeof api.pluginConfig?.loadedMessageTemplate === "string" ? api.pluginConfig.loadedMessageTemplate.trim() : "";
  return configured || DEFAULT_LOADED_MESSAGE_TEMPLATE;
}

function formatLoadedMessage(api, { name, file, path }) {
  const values = {
    name: String(name || "topic"),
    file: String(file || ""),
    path: String(path || file || ""),
  };
  return getLoadedMessageTemplate(api).replace(/\{(name|file|path)\}/g, (_match, key) => values[key] ?? "");
}

function hasVisibleNoticeTarget(sessionKey) {
  return Boolean(extractTelegramIds(sessionKey)?.groupId || extractDiscordIds(sessionKey)?.channelId);
}

function addNoticeTargetMapping(sessionKey, targetKeys) {
  if (!sessionKey) return;
  for (const key of targetKeys) {
    if (!key) continue;
    const sessionKeys = pendingSessionKeysByNoticeTarget.get(key) || new Set();
    sessionKeys.add(sessionKey);
    pendingSessionKeysByNoticeTarget.set(key, sessionKeys);
  }
}

function removeNoticeTargetMappings(sessionKey) {
  if (!sessionKey) return;
  for (const [key, sessionKeys] of pendingSessionKeysByNoticeTarget.entries()) {
    sessionKeys.delete(sessionKey);
    if (sessionKeys.size === 0) pendingSessionKeysByNoticeTarget.delete(key);
  }
}

function getDiscordNoticeTargetKey(accountId, channelId) {
  return channelId ? `discord:${normalizeAccountId(accountId)}:channel:${channelId}` : null;
}

function getTelegramNoticeTargetKeys(accountId, groupId, topicId) {
  if (!groupId) return [];
  const normalized = normalizeAccountId(accountId);
  const keys = [`telegram:${normalized}:chat:${groupId}`];
  if (topicId) keys.push(`telegram:${normalized}:chat:${groupId}:topic:${topicId}`);
  return keys;
}

function getSessionNoticeTargetKeys({ sessionKey, cfg, ctx, accountId }) {
  const telegram = extractTelegramIds(sessionKey);
  if (telegram?.groupId) {
    const keys = new Set(getTelegramNoticeTargetKeys(accountId, telegram.groupId, telegram.topicId));
    if (telegram.topicId) keys.add(`telegram:${normalizeAccountId(accountId)}:topic:${telegram.topicId}`);
    return [...keys];
  }

  const discord = extractDiscordIds(sessionKey);
  const sessionEntry = readSessionEntry(cfg, sessionKey, ctx);
  const keys = new Set();
  const fromSessionKey = getDiscordNoticeTargetKey(accountId, discord?.channelId);
  if (fromSessionKey) keys.add(fromSessionKey);
  const deliveryThreadId = firstString(sessionEntry?.deliveryContext?.threadId, sessionEntry?.origin?.threadId);
  const deliveryTo = firstString(sessionEntry?.deliveryContext?.to, sessionEntry?.origin?.to);
  const deliveryToId = extractIdFromTargetRef(deliveryTo);
  const fromThread = getDiscordNoticeTargetKey(accountId, deliveryThreadId);
  const fromTo = getDiscordNoticeTargetKey(accountId, deliveryToId);
  if (fromThread) keys.add(fromThread);
  if (fromTo) keys.add(fromTo);
  return [...keys];
}

function extractIdFromTargetRef(value) {
  const raw = String(value || "").trim();
  if (!raw) return null;
  const channelMatch = raw.match(/(?:^|:)channel:(\d+)$/) || raw.match(/^channel:(\d+)$/);
  if (channelMatch) return channelMatch[1];
  const numericMatch = raw.match(/^-?\d+$/);
  if (numericMatch) return raw;
  const trailingNumericMatch = raw.match(/:(-?\d+)$/);
  return trailingNumericMatch ? trailingNumericMatch[1] : null;
}

function getMessageSentNoticeTargetKeys(event, ctx) {
  const channel = firstString(ctx?.channelId, event?.metadata?.channel);
  const accountId = normalizeAccountId(firstString(ctx?.accountId, event?.accountId) || "default");
  const targetId = extractIdFromTargetRef(firstString(event?.to, ctx?.conversationId));
  if (channel === "discord") {
    const key = getDiscordNoticeTargetKey(accountId, targetId);
    return key ? [key] : [];
  }
  if (channel === "telegram") {
    const threadId = firstString(event?.threadId, ctx?.threadId);
    const keys = new Set(getTelegramNoticeTargetKeys(accountId, targetId, threadId));
    if (threadId) keys.add(`telegram:${accountId}:topic:${threadId}`);
    return [...keys];
  }
  return [];
}

function resolveQueuedSessionKeys(event, ctx) {
  const sessionKeys = new Set();
  const directSessionKey = firstString(ctx?.sessionKey, event?.sessionKey);
  if (directSessionKey) sessionKeys.add(directSessionKey);
  for (const key of getMessageSentNoticeTargetKeys(event, ctx)) {
    const mapped = pendingSessionKeysByNoticeTarget.get(key);
    if (!mapped) continue;
    for (const sessionKey of mapped) sessionKeys.add(sessionKey);
  }
  return [...sessionKeys];
}

async function injectTopicContext(api, event, ctx) {
  const sessionKey = ctx?.sessionKey || "";
  if (!sessionKey) return undefined;

  const telegram = extractTelegramIds(sessionKey);
  const discord = extractDiscordIds(sessionKey);
  const lookupId = telegram?.topicId || discord?.channelId || null;
  if (!lookupId) return undefined;

  const workspaceDir = resolveWorkspaceDir(api, ctx);
  const cfg = api.config || {};
  const notices = [];
  const { missing, map: topicMap, error } = readTopicMap(workspaceDir);
  if (missing) return undefined;
  if (error) {
    notices.push(`⚠️ topic-context: failed to read topic-map.json: ${String(error)}`);
    queueNotices(sessionKey, notices);
    return undefined;
  }

  const accountId = telegram?.groupId
    ? resolveChannelAccountId({ channel: "telegram", cfg, ctx, sessionKey })
    : discord?.channelId
      ? resolveChannelAccountId({ channel: "discord", cfg, ctx, sessionKey })
      : "default";

  const { entries, isDiscordThread } = await resolveEntriesToInject({
    topicMap,
    lookupId,
    sessionKey,
    discord,
    cfg,
    accountId,
  });
  if (entries.length === 0) {
    queueNotices(sessionKey, notices);
    return undefined;
  }

  const loadedEntries = [];
  const seenFiles = new Set();
  for (const entry of entries) {
    const entryName = getEntryName(entry);
    const entryFiles = normalizeEntryFiles(entry);
    if (entryFiles.length === 0) continue;

    const loadedFiles = [];
    for (const entryFile of entryFiles) {
      const filePath = resolve(workspaceDir, entryFile);
      if (seenFiles.has(filePath)) continue;
      if (!existsSync(filePath)) {
        notices.push(`⚠️ Context file not found for "${entryName}" (${entryFile})`);
        continue;
      }
      try {
        const content = readFileSync(filePath, "utf8");
        seenFiles.add(filePath);
        loadedFiles.push({ entryFile, path: filePath, content });
      } catch (err) {
        notices.push(`⚠️ Failed to read context for "${entryName}" (${entryFile}): ${String(err)}`);
      }
    }
    if (loadedFiles.length > 0) loadedEntries.push({ name: entryName, files: loadedFiles });
  }

  if (loadedEntries.length > 0 && hasVisibleNoticeTarget(sessionKey)) {
    if (isNewSession(workspaceDir, lookupId, ctx?.sessionId || "", { stickyPerTopic: isDiscordThread })) {
      for (const entry of loadedEntries) {
        for (const file of entry.files) {
          notices.push(formatLoadedMessage(api, { name: entry.name, file: file.entryFile, path: file.path }));
        }
      }
    }
  }
  queueNotices(sessionKey, notices);
  addNoticeTargetMapping(sessionKey, getSessionNoticeTargetKeys({ sessionKey, cfg, ctx, accountId }));

  if (loadedEntries.length === 0) return undefined;
  return { prependSystemContext: buildContextBlock(loadedEntries) };
}

function clearMarkerForSession(api, ctx) {
  const sessionKey = ctx?.sessionKey || "";
  if (!sessionKey) return;
  const telegram = extractTelegramIds(sessionKey);
  const discord = extractDiscordIds(sessionKey);
  const lookupId = telegram?.topicId || discord?.channelId || null;
  if (!lookupId) return;
  clearSessionMarker(resolveWorkspaceDir(api, ctx), lookupId);
  pendingNoticesBySession.delete(sessionKey);
  removeNoticeTargetMappings(sessionKey);
}

async function sendQueuedNotices(api, ctx, { requireSuccess = false } = {}) {
  const sessionKey = ctx?.sessionKey || "";
  if (!sessionKey || getStatusMode(api) === "off") return;
  if (requireSuccess && ctx?.success === false) return;
  const notices = pendingNoticesBySession.get(sessionKey);
  if (!notices || notices.length === 0) return;

  const cfg = api.config || {};
  const telegram = extractTelegramIds(sessionKey);
  const discord = extractDiscordIds(sessionKey);
  try {
    if (telegram?.groupId) {
      const accountId = resolveChannelAccountId({ channel: "telegram", cfg, ctx, sessionKey });
      for (const message of notices) {
        await sendTelegramMessage({ cfg, accountId, chatId: telegram.groupId, threadId: telegram.topicId, message });
      }
      pendingNoticesBySession.delete(sessionKey);
      removeNoticeTargetMappings(sessionKey);
      return;
    }
    if (discord?.channelId) {
      const accountId = resolveChannelAccountId({ channel: "discord", cfg, ctx, sessionKey });
      for (const message of notices) {
        await sendDiscordMessage({ cfg, accountId, channelId: discord.channelId, message });
      }
      pendingNoticesBySession.delete(sessionKey);
      removeNoticeTargetMappings(sessionKey);
    }
  } catch (err) {
    api.logger.warn(`topic-context status notice delivery failed: ${String(err)}`);
  }
}

export default definePluginEntry({
  id: PLUGIN_ID,
  name: "Topic Context",
  description: "Injects mapped topic/channel context files without bootstrap delivery races.",
  register(api) {
    api.on("before_prompt_build", async (event, ctx) => injectTopicContext(api, event, ctx), {
      priority: -50,
      timeoutMs: 5000,
    });
    api.on("before_reset", async (_event, ctx) => {
      clearMarkerForSession(api, ctx);
    });
    api.on("message_sent", async (event, ctx) => {
      if (getStatusMode(api) !== "after_message_sent") return;
      const sessionKeys = resolveQueuedSessionKeys(event, ctx);
      for (const sessionKey of sessionKeys) {
        await sendQueuedNotices(api, { ...ctx, sessionKey, success: event?.success }, { requireSuccess: true });
      }
    });
  },
});
