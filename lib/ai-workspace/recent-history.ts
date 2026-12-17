export const WORKSPACE_HISTORY_MAX_MESSAGES = 80;
export const WORKSPACE_HISTORY_FETCH_LIMIT = WORKSPACE_HISTORY_MAX_MESSAGES + 1;
export const WORKSPACE_HISTORY_MAX_CHARACTERS = 30_000;

const OMITTED = "[Earlier conversation messages omitted due to context limits.]\n\n";
type HistoryMessage = { role: string; content: string };

/**
 * Input is scoped, newest-first database rows with a stable tie break.
 * Retain a contiguous suffix of whole messages. Never silently cut the
 * newest exchange; null means that exchange cannot fit the history budget.
 * This is conversation data, not a source of policy or authorization.
 */
export function formatRecentWorkspaceHistory(rows: readonly HistoryMessage[]): string | null {
  const selected: string[] = [];
  let used = 0;
  // An extra row tells us that the database window omitted earlier entries.
  for (const row of rows.slice(0, WORKSPACE_HISTORY_MAX_MESSAGES)) {
    const size = row.role.length + 2 + row.content.length + (selected.length ? 2 : 0);
    // Reserve room for the omission notice only when an older row would remain.
    const marker = selected.length + 1 < rows.length ? OMITTED.length : 0;
    if (used + size + marker > WORKSPACE_HISTORY_MAX_CHARACTERS) break;
    selected.push(`${row.role.toUpperCase()}: ${row.content}`);
    used += size;
  }
  if (selected.length < Math.min(2, rows.length)) return null;
  const omitted = selected.length < rows.length;
  return (omitted ? OMITTED : "") + selected.reverse().join("\n\n");
}
