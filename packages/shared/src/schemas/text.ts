/**
 * Text that PostgreSQL cannot store. The API must refuse it as invalid input;
 * otherwise the database refuses it later and the client gets a 500.
 *
 * - U+0000: not allowed in `text` or `jsonb` values.
 * - A surrogate code unit without its partner (half of an emoji, for
 *   example): not valid Unicode, so it cannot be encoded as UTF-8. Two
 *   different such strings would also be sent to the database as the same
 *   replacement character.
 */
// eslint-disable-next-line no-control-regex -- matching the NUL character is the purpose
const UNSTORABLE = /\u0000|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

export const UNSTORABLE_TEXT_MESSAGE =
  'must not contain the NUL character or incomplete Unicode characters';

export function isStorableText(value: string): boolean {
  return !UNSTORABLE.test(value);
}

/** `isStorableText` for every key and string inside a JSON value. */
export function isStorableJson(value: unknown): boolean {
  // An explicit stack: a deeply nested document must not overflow the call stack.
  const pending: unknown[] = [value];
  while (pending.length > 0) {
    const current = pending.pop();
    if (typeof current === 'string') {
      if (!isStorableText(current)) return false;
    } else if (Array.isArray(current)) {
      for (const item of current) pending.push(item);
    } else if (typeof current === 'object' && current !== null) {
      for (const [key, item] of Object.entries(current)) {
        if (!isStorableText(key)) return false;
        pending.push(item);
      }
    }
  }
  return true;
}
