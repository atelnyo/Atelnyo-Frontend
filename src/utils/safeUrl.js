/**
 * src/utils/safeUrl.js
 *
 * `new URL(value).hostname` throws on any malformed value — a stored
 * contact/external link the user typed as "example.com" (no scheme), an
 * empty string left by an old import, or a placeholder. Rendering that
 * inside a component crashed the whole page into the global error
 * boundary (MusicSheet / TalentSheet / Chatbot link previews all did it).
 *
 * These helpers never throw: an unparseable value simply yields '' and
 * the caller renders nothing where the hostname would have been.
 */

/** Hostname of an absolute http(s) URL, without a leading "www.". */
export function hostnameOf(value) {
  try {
    const url = new URL(String(value || ''));
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return '';
    }
    return url.hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

/** True when `value` is an absolute http(s) URL. */
export function isHttpUrl(value) {
  return hostnameOf(value) !== '';
}
