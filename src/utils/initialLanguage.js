/**
 * src/utils/initialLanguage.js
 *
 * Single source of truth for the interface language resolved on a cold
 * boot.
 *
 * Two call sites must agree byte-for-byte:
 *   • App.jsx — seeds its `lang` state with this value.
 *   • main.jsx — decides BEFORE the first paint whether the Spanish
 *     inline dictionary (73 KB gzipped) has to be fetched, so Spanish
 *     users never see a frame of English inline copy and ht/en/fr
 *     users never download that chunk.
 *
 * Priority: explicit localized URL (/es-ES/…) → saved manual choice →
 * ordered browser languages → platform default. Country detection is
 * intentionally NOT a language signal.
 */
import { normalizeSupportedLanguage } from './i18n';
import { parseLocaleCountry } from './localeUrl';
import { SUPPORTED_LANGUAGES, DEFAULT_LANGUAGE } from '../config/markets';
import { getSupportedBrowserLanguage } from '../services/location/localeService';

export function resolveInitialLanguage() {
  let pathname = '';
  let stored = null;
  try {
    pathname = typeof window !== 'undefined' ? window.location.pathname : '';
    stored = localStorage.getItem('atelnyo_lang');
  } catch (_) {
    // Private mode / SSR: fall through to the browser+default signals.
  }

  const p = parseLocaleCountry(pathname);
  if (p.valid) return p.language;

  const savedLanguage = normalizeSupportedLanguage(stored);
  if (savedLanguage) {
    // Normalize the stored preference value in place (e.g. 'ES' -> 'es').
    if (savedLanguage !== stored) {
      try { localStorage.setItem('atelnyo_lang', savedLanguage); } catch (_) {}
    }
    return savedLanguage;
  }
  if (stored) {
    try { localStorage.removeItem('atelnyo_lang'); } catch (_) {}
  }

  // Browser language is the first-visit preference signal. The FULL
  // ordered list is walked against the platform's supported languages
  // so an OS set to an unsupported language (de-DE) still matches a
  // supported preference (fr-FR). Auto-detect on first visit, but never
  // persist — the user's explicit choice always wins on reload.
  const browserLang = getSupportedBrowserLanguage(SUPPORTED_LANGUAGES);
  if (browserLang) {
    return browserLang;
  }
  return DEFAULT_LANGUAGE;
}
