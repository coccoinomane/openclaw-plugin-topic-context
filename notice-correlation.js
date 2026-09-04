export function selectQueuedSessionKeys({ directSessionKey, targetKeys, pendingByTarget }) {
  if (directSessionKey) return [directSessionKey];

  for (const key of targetKeys) {
    const mapped = pendingByTarget.get(key);
    if (!mapped) continue;
    if (mapped.size === 1) return [...mapped];
    if (key.includes(":topic:") || key.includes(":thread:")) return [];
  }
  return [];
}
