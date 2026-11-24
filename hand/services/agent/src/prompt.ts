/**
 * Hexi's system prompt lives in services/agent/prompts:
 *   soul.md         who Hexi is and how Hexi sounds
 *   instructions.md how Hexi answers and uses tools
 * Both are read on every turn, so edits apply without a restart.
 * `{{name}}` placeholders are filled from `vars`. Per-turn facts (time, owned
 * resources, memories) are a separate message built by context.ts, so this text
 * stays identical turn to turn and the provider's prompt cache keeps it.
 */

const FILES = ["soul.md", "instructions.md"] as const;
export type PromptFile = (typeof FILES)[number];

/** Read from disk on every turn under Node; the Worker bundles the files and sets its own source. */
let source: (file: PromptFile) => Promise<string> = async (file) => {
  const { readFile } = await import("node:fs/promises");
  return readFile(new URL(`../prompts/${file}`, import.meta.url), "utf8");
};

export function setPromptSource(fn: (file: PromptFile) => Promise<string>): void {
  source = fn;
}

export async function buildSystemPrompt(opts: { vars: Record<string, string> }): Promise<string> {
  const parts = await Promise.all(FILES.map((file) => source(file)));
  const filled = parts.map((text, i) =>
    text.replace(/\{\{(\w+)\}\}/g, (match, key: string) => {
      const value = opts.vars[key];
      if (value !== undefined) return value;
      console.warn(`[agent] ${FILES[i]}: no value for ${match}`);
      return match;
    }),
  );
  return filled.map((s) => s.trim()).join("\n\n");
}
