import { describe, expect, it } from 'vitest';
import { localeFromPath, localePath, stripLocale } from './locale-path';

describe('localeFromPath', () => {
  it('treats unprefixed paths as English', () => {
    expect(localeFromPath('/')).toBe('en');
    expect(localeFromPath('/agent')).toBe('en');
    expect(localeFromPath(null)).toBe('en');
  });

  it('reads the /ko prefix as Korean, but not look-alike paths', () => {
    expect(localeFromPath('/ko')).toBe('ko');
    expect(localeFromPath('/ko/')).toBe('ko');
    expect(localeFromPath('/ko/agent')).toBe('ko');
    expect(localeFromPath('/korea')).toBe('en');
    expect(localeFromPath('/kook/agent')).toBe('en');
  });
});

describe('stripLocale and localePath', () => {
  it('round-trips both locales', () => {
    for (const path of ['/', '/agent']) {
      expect(stripLocale(localePath('ko', path))).toBe(path);
      expect(stripLocale(localePath('en', path))).toBe(path);
    }
  });

  it('builds the expected URLs', () => {
    expect(localePath('ko', '/')).toBe('/ko');
    expect(localePath('ko', '/agent')).toBe('/ko/agent');
    expect(localePath('en', '/agent')).toBe('/agent');
    expect(localePath('ko', 'agent')).toBe('/ko/agent');
    expect(stripLocale('/ko/')).toBe('/');
    expect(stripLocale('/korea')).toBe('/korea');
  });
});
