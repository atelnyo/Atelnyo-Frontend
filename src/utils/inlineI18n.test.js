import { describe, it, expect } from 'vitest';
import { inlineText, isInlineEsLoaded, loadInlineEs } from './inlineI18n';

describe('inlineText — Spanish dictionary is loaded on demand', () => {
  it('returns English untouched before the dictionary is requested', () => {
    expect(isInlineEsLoaded()).toBe(false);
    expect(inlineText('es', 'Reload')).toBe('Reload');
  });

  it('leaves ht/en/fr alone at all times', () => {
    expect(inlineText('ht', 'Reload')).toBe('Reload');
    expect(inlineText('en', 'Reload')).toBe('Reload');
    expect(inlineText('fr', 'Reload')).toBe('Reload');
  });

  it('translates once the dictionary has been loaded', async () => {
    await loadInlineEs();
    expect(isInlineEsLoaded()).toBe(true);
    expect(inlineText('es', 'Reload')).toBe('Recargar');
    expect(inlineText('es', 'Save')).toBe('Guardar');
  });

  it('returns the original English when no Spanish entry exists', async () => {
    await loadInlineEs();
    expect(inlineText('es', 'No such literal exists anywhere')).toBe(
      'No such literal exists anywhere',
    );
  });

  it('loads only once for concurrent callers', async () => {
    const [a, b] = await Promise.all([loadInlineEs(), loadInlineEs()]);
    expect(a).toBe(b);
    expect(Object.keys(a).length).toBeGreaterThan(0);
  });
});
