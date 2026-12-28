// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/**
 * The words themselves live one slice per module (`<module>/strings/en.ts`),
 * composed into one table per language by `strings.<lang>.ts`; this
 * suite checks that every registered language table is COMPLETE and consistent,
 * and that the composition itself is sound.
 *
 * Everything below loops over `STRINGS` rather than naming the languages. That
 * is the point: adding `strings.<lang>.ts` and one line in the registry brings
 * it under all of these checks without touching this file. TypeScript already
 * guarantees the key set (a table is typed `StringTable`); what it cannot see is
 * an empty value, a dropped `{placeholder}`, or a table that was copied from
 * English and never translated.
 */
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_TRANSLATE,
  LANGUAGES,
  LANGUAGE_NAME,
  LOCALE,
  STRINGS,
  detectBrowserLanguage,
  interpolate,
  isLanguage,
  languageFrom,
  plural,
  t,
  translator,
  type Language,
  type StringKey,
} from './strings';
import { CANVAS_SHORTCUTS } from '../editor/keymap';
import { fillKeys } from './keyNames';
import { EN as adaptersEn } from '../adapters/strings/en';
import { EN as providersEn } from '../providers/strings/en';
import { EN as appEn } from '../app/strings/en';
import { EN as unitsEn } from '../units/strings/en';
import { EN as guidanceEn } from '../guidance/strings/en';
import { EN as organisationEn } from '../organisation/strings/en';
import { EN as decisionsEn } from '../decisions/strings/en';
import { EN as observationsEn } from '../observations/strings/en';
import { EN as operatingEn } from '../operating/strings/en';
import { EN as documentationEn } from '../documentation/strings/en';
import { EN as editorEn } from '../editor/strings/en';
import { EN as modelEn } from '../model/strings/en';
import { EN as platformEn } from '../platform/strings/en';
import { EN as projectsEn } from '../projects/strings/en';
import { EN as roadmapEn } from '../roadmap/strings/en';
import { EN as searchEn } from '../search/strings/en';
import { EN as businessEn } from '../business/strings/en';
import { EN as technologyEn } from '../technology/strings/en';
import { EN as peopleEn } from '../people/strings/en';
import { EN as commentsEn } from '../comments/strings/en';
import { EN as principlesEn } from '../principles/strings/en';
import { EN as blocksEn } from '../blocks/strings/en';
import { EN as schematicEn } from '../schematic/strings/en';
import { EN as widgetsEn } from '../widgets/strings/en';
import { EN as helpEn } from '../help/strings/en';
import { EN as commonEn } from './strings/en';

/** Every slice, by the module that owns it — the composition, spelled out once. */
const SLICES: Record<string, Record<string, string>> = {
  adapters: adaptersEn, app: appEn, common: commonEn, decisions: decisionsEn,
  documentation: documentationEn, editor: editorEn, model: modelEn, platform: platformEn,
  scopes: projectsEn, roadmap: roadmapEn, search: searchEn, business: businessEn,
  technology: technologyEn, observations: observationsEn, providers: providersEn, people: peopleEn, comments: commentsEn, principles: principlesEn, blocks: blocksEn, schematic: schematicEn, widgets: widgetsEn, operating: operatingEn, help: helpEn,
  units: unitsEn, guidance: guidanceEn, organisation: organisationEn,
};

/** English is the schema, so its keys are THE keys. */
const keys = Object.keys(STRINGS.en) as StringKey[];

/** Every registered language, which is what all the completeness checks run over. */
const languages = Object.keys(STRINGS) as Language[];

/** The other languages: the ones that must differ from the schema's wording. */
const translations = languages.filter((language) => language !== 'en');

const placeholders = (value: string) =>
  (value.match(/\{(\w+)\}/g) ?? []).slice().sort().join(',');

describe('the string registry', () => {
  it('registers English, Dutch and German, each by its own name, all in the toggle', () => {
    expect(languages.slice().sort()).toEqual(['de', 'en', 'nl']);
    // A proper noun: "Deutsch" on a Dutch screen, so a German finds it.
    for (const language of languages) {
      const own = STRINGS[language][LANGUAGE_NAME[language]];
      for (const other of languages) {
        expect(STRINGS[other][LANGUAGE_NAME[language]]).toBe(own);
      }
    }
    // A language in the registry but not in LANGUAGES exists and is unreachable.
    expect([...LANGUAGES].sort()).toEqual(languages.slice().sort());
  });

  it('names every registered language in the common vocabulary', () => {
    for (const language of languages) {
      expect(LANGUAGE_NAME[language], language).toBeDefined();
      expect(LOCALE[language], language).toMatch(/^[a-z]{2}-[A-Z]{2}$/);
    }
  });

  it('recognises exactly the registered languages', () => {
    for (const language of languages) expect(isLanguage(language), language).toBe(true);
    expect(isLanguage('fr')).toBe(false);
  });
});

describe.each(languages)('the %s table is complete', (language) => {
  const table = STRINGS[language];

  it('has exactly the schema keys — none missing, none extra', () => {
    expect(Object.keys(table).sort()).toEqual(keys.slice().sort());
  });

  it('has no empty value', () => {
    for (const key of keys) {
      expect(table[key].trim(), `${language}.${key}`).not.toBe('');
    }
  });

  it('keeps every {placeholder} the schema uses', () => {
    for (const key of keys) {
      expect(placeholders(table[key]), `${language}.${key}`)
        .toBe(placeholders(STRINGS.en[key]));
    }
  });

  it('is reachable through t() for every key', () => {
    for (const key of keys) {
      expect(t(language, key), `${language}.${key}`).toBe(fillKeys(table[key], language));
    }
  });
});

describe.each(translations)('the %s table is actually translated', (language) => {
  it('does not simply repeat the English wording', () => {
    // A handful legitimately do (proper nouns, "Actor", "Protocol", …). The test
    // guards the ratio, so a table that was copied from English and never
    // translated fails loudly while a few shared words stay allowed.
    const identical = keys.filter((key) => STRINGS[language][key] === STRINGS.en[key]);
    expect(identical.length).toBeLessThan(keys.length * 0.2);
  });
});

describe('t', () => {
  it('looks a key up in the requested language', () => {
    expect(t('en', 'common.cancel')).toBe('Cancel');
    expect(t('nl', 'common.cancel')).toBe('Annuleren');
  });

  it('interpolates named parameters', () => {
    expect(t('en', 'toolbar.backTo', { name: 'Landscape' })).toBe('Back to Landscape');
    expect(t('nl', 'toolbar.backTo', { name: 'Landschap' })).toBe('Terug naar Landschap');
  });

  it('falls back to English for an unknown language, and to the key itself for an unknown key', () => {
    expect(t('fr' as Language, 'common.cancel')).toBe('Cancel');
    expect(t('en', 'no.such.key' as StringKey)).toBe('no.such.key');
  });

});

describe('interpolate', () => {
  it('leaves a placeholder standing when no parameter matches', () => {
    expect(interpolate('Back to {name}')).toBe('Back to {name}');
    expect(interpolate('Back to {name}', { other: 'x' })).toBe('Back to {name}');
  });

  it('replaces every occurrence', () => {
    expect(interpolate('{a} and {a} and {b}', { a: 1, b: 2 })).toBe('1 and 1 and 2');
  });
});

describe('translator', () => {
  it('binds a language', () => {
    expect(translator('nl')('common.close')).toBe('Sluiten');
    expect(translator('en')('common.close')).toBe('Close');
  });

  it('defaults to English so pure label tables keep their wording', () => {
    expect(DEFAULT_TRANSLATE('common.close')).toBe('Close');
  });
});

describe('plural', () => {
  it('picks the singular for one and the plural otherwise', () => {
    const keysOf = { one: 'inspector.elementsOne', other: 'inspector.elementsOther' } as const;
    expect(plural(translator('en'), keysOf, 1)).toBe('1 element');
    expect(plural(translator('en'), keysOf, 3)).toBe('3 elements');
    expect(plural(translator('nl'), keysOf, 1)).toBe('1 element');
    expect(plural(translator('nl'), keysOf, 3)).toBe('3 elementen');
  });
});

describe('detectBrowserLanguage', () => {
  it('picks Dutch for any nl- tag', () => {
    expect(detectBrowserLanguage(['nl-NL', 'en-GB'])).toBe('nl');
    expect(detectBrowserLanguage('nl')).toBe('nl');
    expect(detectBrowserLanguage(['NL-be'])).toBe('nl');
  });

  it('picks German for its tags', () => {
    expect(detectBrowserLanguage(['de-DE', 'en'])).toBe('de');
    expect(detectBrowserLanguage(['de-AT'])).toBe('de');
  });

  it('picks English for anything else', () => {
    expect(detectBrowserLanguage(['en-US'])).toBe('en');
    expect(detectBrowserLanguage(['fr-FR', 'it'])).toBe('en');
    expect(detectBrowserLanguage([])).toBe('en');
    expect(detectBrowserLanguage(undefined)).toBe('en');
  });

  it('reads a Frisian browser as Dutch, now that Frisian is not offered', () => {
    expect(detectBrowserLanguage(['fy-NL', 'en'])).toBe('nl');
    expect(detectBrowserLanguage('fy')).toBe('nl');
  });

  it('honours order — the first understood tag wins', () => {
    expect(detectBrowserLanguage(['fr', 'nl', 'en'])).toBe('nl');
    expect(detectBrowserLanguage(['fr', 'en', 'nl'])).toBe('en');
  });

  it('ignores non-string entries', () => {
    expect(detectBrowserLanguage([undefined as unknown as string, 'nl'])).toBe('nl');
  });
});

describe('isLanguage', () => {
  it('accepts only registered languages', () => {
    expect(isLanguage('nl')).toBe(true);
    expect(isLanguage('en')).toBe(true);
    expect(isLanguage('de')).toBe(true);
    expect(isLanguage('fy')).toBe(false);
    expect(isLanguage('fr')).toBe(false);
    expect(isLanguage(undefined)).toBe(false);
    expect(isLanguage('toString')).toBe(false);
  });
});

describe('languageFrom', () => {
  it('reads each of ours as itself', () => {
    for (const language of languages) expect(languageFrom(language)).toBe(language);
  });

  it('reads a stored Frisian as Dutch, without complaint', () => {
    expect(languageFrom('fy')).toBe('nl');
  });

  it('reads anything else as nothing', () => {
    expect(languageFrom('fr')).toBeUndefined();
    expect(languageFrom('FY')).toBeUndefined();
    expect(languageFrom('toString')).toBeUndefined();
    expect(languageFrom('hasOwnProperty')).toBeUndefined();
    expect(languageFrom(undefined)).toBeUndefined();
    expect(languageFrom(42)).toBeUndefined();
  });
});

describe('the keymap and the tables agree', () => {
  it('gives every shortcut a translated label in every language', () => {
    for (const def of CANVAS_SHORTCUTS) {
      for (const language of languages) {
        expect(t(language, def.labelKey), `${language}.${def.id}`).not.toBe(def.labelKey);
      }
    }
  });
});

describe('the composition', () => {
  it('loses no key and adds none: the table is exactly the slices together', () => {
    const composed = new Set(keys);
    for (const [module, slice] of Object.entries(SLICES)) {
      for (const key of Object.keys(slice)) {
        expect(composed.has(key as StringKey), `${module} owns ${key}, which the table does not have`).toBe(true);
      }
    }
    const owned = new Set(Object.values(SLICES).flatMap((slice) => Object.keys(slice)));
    for (const key of keys) {
      expect(owned.has(key), `${key} is in the table but no module owns it`).toBe(true);
    }
  });

  it('lets no two modules define the same key', () => {
    // A spread would silently let the later slice win, and the loser's module
    // would go on believing it owned the word.
    const owner = new Map<string, string>();
    const clashes: string[] = [];
    for (const [module, slice] of Object.entries(SLICES)) {
      for (const key of Object.keys(slice)) {
        const first = owner.get(key);
        if (first) clashes.push(`${key}: ${first} and ${module}`);
        else owner.set(key, module);
      }
    }
    expect(clashes).toEqual([]);
  });
});
