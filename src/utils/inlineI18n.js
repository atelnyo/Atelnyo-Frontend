/**
 * src/utils/inlineI18n.js
 *
 * `inlineText(lang, english)` fills the gap left by components that
 * still carry inline copy as `lang === 'ht' ? 'Kreyòl' : 'English'`
 * conditionals: when the active interface language is Spanish, it
 * returns the Spanish counterpart of the English branch.
 *
 * Lookup order:
 *   1. exact English value in src/data/translations.js (reverse map)
 *   2. exact English value in src/data/inlineTranslations.es.js
 *   3. the original English text
 *
 * The Spanish inline dictionary is 244 KB of source (~73 KB gzipped)
 * and is used by ~250 components, so importing it statically put it in
 * the critical `index-*.js` chunk for EVERY visitor. It is now loaded
 * on demand via `loadInlineEs()` — main.jsx awaits it before the first
 * paint only when the resolved language is Spanish, and App.jsx awaits
 * it before switching the interface INTO Spanish. Non-Spanish
 * languages are returned untouched, so ht/en/fr behaviour cannot
 * regress; if the chunk fails to load, Spanish falls back to English
 * inline copy instead of breaking the render.
 *
 * The reverse maps are built lazily once per page load (and rebuilt
 * once the Spanish dictionary arrives).
 */
import { translations } from '../data/translations';

let inlineEs = null;
let inlineEsPromise = null;
let reverseMap = null;

/** True once the Spanish inline dictionary is in memory. */
export function isInlineEsLoaded() {
  return inlineEs !== null;
}

/**
 * Fetch the Spanish inline dictionary once. Never rejects: a failed
 * load resolves to an empty map so callers can keep rendering.
 */
export function loadInlineEs() {
  if (inlineEs) return Promise.resolve(inlineEs);
  if (!inlineEsPromise) {
    inlineEsPromise = import('../data/inlineTranslations.es')
      .then((mod) => {
        inlineEs = (mod && mod.INLINE_ES) || {};
        reverseMap = null; // rebuild including the freshly loaded entries
        return inlineEs;
      })
      .catch(() => {
        // Allow a later retry (e.g. a language switch) instead of
        // caching the failure for the whole session.
        inlineEsPromise = null;
        inlineEs = {};
        reverseMap = null;
        return inlineEs;
      });
  }
  return inlineEsPromise;
}

function buildReverseMap() {
  const map = new Map();
  const en = translations.en || {};
  const es = translations.es || {};
  for (const key of Object.keys(en)) {
    const english = en[key];
    const spanish = es[key];
    if (typeof english === 'string' && typeof spanish === 'string' && !map.has(english)) {
      map.set(english, spanish);
    }
  }
  const inline = inlineEs || {};
  for (const [english, spanish] of Object.entries(inline)) {
    if (typeof spanish === 'string' && spanish && !map.has(english)) {
      map.set(english, spanish);
    }
  }
  return map;
}

export function inlineText(lang, english) {
  if (lang !== 'es' || typeof english !== 'string') return english;
  if (!reverseMap) reverseMap = buildReverseMap();
  return reverseMap.get(english) || english;
}
