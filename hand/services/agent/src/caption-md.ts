/**
 * Caption replies may use only **bold** / *italic* (and __ / _).
 * Strip every other markdown form before TTS / say events.
 */
export function restrictCaptionMarkdown(text: string): string {
  let s = text.replace(/\r\n/g, "\n");
  s = s.replace(/```[\s\S]*?```/g, (block) =>
    block.replace(/^```\w*\n?/, "").replace(/```$/, "").trim(),
  );
  s = s.replace(/`([^`]+)`/g, "$1");
  s = s.replace(/!\[([^\]]*)\]\([^)]+\)/g, "$1");
  s = s.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1");
  s = s.replace(/^#{1,6}\s+/gm, "");
  s = s.replace(/^>\s?/gm, "");
  s = s.replace(/^\s*\d+\.\s+/gm, "");
  s = s.replace(/^\s*[-+]\s+/gm, "");
  s = s.replace(/^\s*\*\s+/gm, "");
  s = s.replace(/^\s*([-*_]){3,}\s*$/gm, "");
  return s.replace(/\s+/g, " ").trim();
}
