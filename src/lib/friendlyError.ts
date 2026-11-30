/**
 * Turn raw KAP / platform errors into one plain sentence that says what to do.
 * The original text is kept after "Details:" so it can still be reported.
 *
 *   friendlyError("422 reference_not_found ... undefined tool 'find_x'")
 *   → "find_x is not a tool of this tenant's KAP configuration. Remove it, or ask a platform administrator to add it.\nDetails: …"
 */
const RULES: [RegExp, (m: RegExpMatchArray) => string][] = [
  [/undefined tool '([^']+)'|unknown tool[: ]+'?([\w.-]+)/i, (m) => `${m[1] || m[2]} is not a tool of this tenant's KAP configuration. Remove it, or ask a platform administrator to add it.`],
  [/ran longer than its time limit|time limit|timed? ?out|deadline exceeded/i, () => 'It took longer than the time limit. Raise the timeout (the agent step timeout, or the workflow max duration) and try again.'],
  [/failed to fetch|networkerror|econnrefused|not reachable|could not connect|connection refused/i, () => 'The server could not be reached. Check that it is running, then try again.'],
  [/\b401\b|unauthori[sz]ed|please log in/i, () => 'Your sign-in or API token is not valid any more. Sign in again.'],
  [/\b403\b|forbidden|permission denied|not allowed/i, () => "You don't have permission to do this. Ask a tenant administrator for access."],
  [/\b409\b|already exists|duplicate/i, () => 'Something with this name already exists. Choose another name.'],
  [/\b5\d\d\b|internal server error|bad gateway|service unavailable/i, () => 'The server had a problem. Try again in a moment; if it keeps failing, report the details below.'],
];

/** Raw messages that are already plain sentences are returned unchanged. */
export function friendlyError(raw: string): string {
  const text = (raw || '').trim();
  if (!text) return text;
  for (const [rx, say] of RULES) {
    const m = text.match(rx);
    if (m) {
      const msg = say(m);
      return msg === text ? text : `${msg}\nDetails: ${text.length > 240 ? text.slice(0, 240) + '…' : text}`;
    }
  }
  return text;
}

/** Labels of actions that destroy, stop or remove something (danger styling, safe default focus). */
export const isDestructive = (label: string) => /^(delete|remove|revoke|disable|deactivate|discard|cancel|stop|reset|replace|purge|archive|unlink|detach)\b/i.test(label.trim());
