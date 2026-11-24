import { LlmError } from "./llm.js";

/** What Hexi says when the model call itself fails. The detail goes to the log, not the speaker. */
export function friendlyError(err: unknown): string {
  if (err instanceof LlmError) {
    if (err.status === 401 || err.status === 403) return "My model key isn't working. Someone needs to check my server settings.";
    if (err.status === 429) return "I'm being rate limited just now. Give me a minute and try again.";
    if (err.status && err.status >= 500) return "My brain's not answering just now. Try again in a moment.";
    if (/context|too long|maximum/i.test(err.message)) return "That conversation got too long for me. Ask again and I'll start fresh.";
    return "Something went wrong on my side. Try that again?";
  }
  if (err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError")) {
    return "My brain took too long to answer. Try again?";
  }
  if (err instanceof Error && /fetch failed|ECONNREFUSED|ENOTFOUND|ETIMEDOUT/.test(`${err.message} ${(err as { cause?: Error }).cause?.message ?? ""}`)) {
    return "I can't reach my model just now. The network might be down.";
  }
  return "Something went wrong on my side. Try that again?";
}
