/**
 * Finds the room members an agent's message names without tagging them. A member is told of
 * a message only when it tags them, and an agent that is not tagged never sees it.
 */

/** `text` with code and web addresses blanked out, every other character where it was. */
function withoutCode(text: string): string {
  const blank = (m: string) => m.replace(/[^\n]/g, ' ');
  return text
    .replace(/```[\s\S]*?(?:```|$)/g, blank)
    .replace(/`[^`\n]*`/g, blank)
    .replace(/\bhttps?:\/\/\S+/g, blank);
}

/** Member names hold letters, digits, "-" and "_" only, so none of them means anything in a pattern. */
const pattern = (name: string) => name.replace(/[^A-Za-z0-9_-]/g, '');

/** Words that often come before the name of the one being spoken to, at the start of a line. */
const GREETING = '(?:hi|hey|hello|ok|okay|sure|yes|no|sorry)';

/**
 * `text` with an @ put before each of `names` where the message speaks to them and wants
 * something of them: at the start of a line before a comma, a colon or a dash ("Sam, could
 * you…", "Hey Sam: …"), or after a comma at the end of a question ("Could you check this,
 * Sam?"). A line that only thanks or praises them ("Thanks, Sam.") is left alone, so an
 * agent is not set off by a thank-you.
 */
export function tagVocatives(text: string, names: string[]): string {
  const masked = withoutCode(text);
  const at = new Set<number>();
  for (const name of names) {
    const n = pattern(name);
    if (!n) continue;
    const lead = new RegExp(`(^|\\n)([ \\t]*(?:${GREETING}[,!]?[ \\t]+)?)${n}(?=[ \\t]*[,:]|[ \\t]+[—–-][ \\t])`, 'gi');
    for (const m of masked.matchAll(lead)) at.add((m.index ?? 0) + m[1]!.length + m[2]!.length);
    const tail = new RegExp(`(,[ \\t]*)${n}(?=[ \\t]*\\?+[ \\t]*(?:\\n|$))`, 'gi');
    for (const m of masked.matchAll(tail)) at.add((m.index ?? 0) + m[1]!.length);
  }
  let out = text;
  for (const i of [...at].sort((a, b) => b - a)) out = `${out.slice(0, i)}@${out.slice(i)}`;
  return out;
}

/**
 * Those of `names` that `text` writes as a word of their own with no @ before it. A name
 * inside code, a web address, a file path or a longer word does not count.
 */
export function namedWithoutTag(text: string, names: string[]): string[] {
  const masked = withoutCode(text);
  return names.filter((name) => {
    const n = pattern(name);
    return !!n && new RegExp(`(?<![A-Za-z0-9_@/\\\\.-])${n}(?![A-Za-z0-9_/\\\\-]|\\.[A-Za-z0-9])`).test(masked);
  });
}
