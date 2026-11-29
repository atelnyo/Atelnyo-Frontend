import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { resolveInitialLanguage } from './initialLanguage';

function setPath(pathname) {
  window.history.replaceState({}, '', pathname);
}

function setBrowserLanguages(languages) {
  Object.defineProperty(window.navigator, 'languages', {
    value: languages,
    configurable: true,
  });
  Object.defineProperty(window.navigator, 'language', {
    value: languages[0],
    configurable: true,
  });
}

describe('resolveInitialLanguage', () => {
  const originalLanguages = window.navigator.languages;

  beforeEach(() => {
    localStorage.clear();
    setPath('/');
    setBrowserLanguages(['en-US']);
  });

  afterEach(() => {
    localStorage.clear();
    setPath('/');
    Object.defineProperty(window.navigator, 'languages', {
      value: originalLanguages,
      configurable: true,
    });
    vi.restoreAllMocks();
  });

  it('lets an explicit localized URL win over the stored preference', () => {
    localStorage.setItem('atelnyo_lang', 'ht');
    // Spanish ships on markets like US/DO — there is no 'ES' market, so a
    // localized Spanish path is /es-US/…, not /es-ES/….
    setPath('/es-US/store');
    expect(resolveInitialLanguage()).toBe('es');
  });

  it('uses the saved preference and normalizes it in place', () => {
    localStorage.setItem('atelnyo_lang', 'ES');
    expect(resolveInitialLanguage()).toBe('es');
    expect(localStorage.getItem('atelnyo_lang')).toBe('es');
  });

  it('falls back to the first supported browser language', () => {
    setBrowserLanguages(['es-ES', 'en-US']);
    expect(resolveInitialLanguage()).toBe('es');
  });

  it('skips unsupported browser languages and lands on the default', () => {
    setBrowserLanguages(['de-DE']);
    expect(resolveInitialLanguage()).toBe('en');
  });

  it('drops an unsupported stored value instead of trusting it', () => {
    localStorage.setItem('atelnyo_lang', 'de');
    setBrowserLanguages(['fr-FR']);
    expect(resolveInitialLanguage()).toBe('fr');
    expect(localStorage.getItem('atelnyo_lang')).toBeNull();
  });
});
