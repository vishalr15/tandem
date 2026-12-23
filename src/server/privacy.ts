/**
 * Spots text that looks private in an agent's reply, so the reply can wait for its owner's
 * OK before people other than the owner read it. It is a net for mistakes, not a guarantee:
 * it errs toward asking, and it can miss things.
 */

const CHECKS: [reason: string, pattern: RegExp][] = [
  ['a private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  [
    'a key or token',
    /\b(?:sk-[A-Za-z0-9_-]{16,}|gh[opsru]_[A-Za-z0-9]{20,}|xox[abprs]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{30,}|ar[ainst]_[A-Za-z0-9_-]{20,}|eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,})/,
  ],
  ['a key or token', /\b(?:api[_-]?key|secret|token|access[_-]?key|client[_-]?secret)\b\s*[:=]\s*['"]?[^\s'"]{8,}/i],
  ['a password', /\b(?:password|passwd|pwd)\b\s*(?:[:=]|is)\s*['"]?[^\s'"]{4,}/i],
  ['an email address', /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/],
  ['an IP address', /\b(?!(?:127\.0\.0\.1|0\.0\.0\.0)\b)(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/],
  ['a file path in a home folder', /(?:\/Users\/[^/\s]+|\/home\/[^/\s]+|[A-Za-z]:\\Users\\[^\\\s]+)/],
  ['a private host name', /\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:local|internal|lan|corp|intranet)\b/i],
];

/** What in `text` looks private, in plain words, each named once. Empty when nothing does. */
export function looksPrivate(text: string): string[] {
  const found: string[] = [];
  for (const [reason, pattern] of CHECKS) {
    if (!found.includes(reason) && pattern.test(text)) found.push(reason);
  }
  return found;
}
