import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SUPPORTED_LOCALES,
  TRANSLATIONS,
  formatBytes,
  getFolderDisplayName,
  getHtmlLang,
  t,
} from './translations';

test('all three locales define identical translation keys with non-empty values', () => {
  const baseKeys = Object.keys(TRANSLATIONS['pt-BR']).sort();
  for (const localeInfo of SUPPORTED_LOCALES) {
    const dict = TRANSLATIONS[localeInfo.code];
    const keys = Object.keys(dict).sort();
    assert.deepEqual(keys, baseKeys, `Key mismatch for locale ${localeInfo.code}`);
    for (const key of keys) {
      const value = dict[key as keyof typeof dict];
      assert.ok(value.trim().length > 0, `Empty translation for ${localeInfo.code}.${key}`);
    }
  }
});

test('translation interpolation substitutes named parameters accurately', () => {
  assert.equal(t('pt-BR', 'selectedCount', { count: 3 }), '3 selecionado(s)');
  assert.equal(t('en-US', 'selectedCount', { count: 3 }), '3 selected');
  assert.equal(t('ko-KO', 'selectedCount', { count: 3 }), '3개 선택됨');
});

test('system folder names localize while custom folders keep user names', () => {
  const reportsFolder = { id: 'reports', name: 'Reports', isSystem: true, createdAt: 1 };
  const customFolder = { id: 'custom-1', name: 'Fiscal 2026', createdAt: 1 };

  assert.equal(getFolderDisplayName(reportsFolder, 'pt-BR'), 'Relatórios');
  assert.equal(getFolderDisplayName(reportsFolder, 'en-US'), 'Reports');
  assert.equal(getFolderDisplayName(reportsFolder, 'ko-KO'), '보고서');
  assert.equal(getFolderDisplayName(customFolder, 'ko-KO'), 'Fiscal 2026');
});

test('formatBytes and getHtmlLang return valid locale outputs', () => {
  assert.equal(formatBytes(512, 'en-US'), '512 B');
  assert.match(formatBytes(2048, 'en-US'), /2\.0 KB/);
  assert.equal(getHtmlLang('pt-BR'), 'pt-BR');
  assert.equal(getHtmlLang('en-US'), 'en-US');
  assert.equal(getHtmlLang('ko-KO'), 'ko');
});
