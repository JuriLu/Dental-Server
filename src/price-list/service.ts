import type { Language } from '../users/user';

export type Currency = 'ALL' | 'EUR';
export const CURRENCIES: readonly Currency[] = ['ALL', 'EUR'];

/** One entry of the price list (`ServiceInput` in openapi.yaml). */
export type Service = {
  name: string;
  /** Name per app language; `null` means "use `name`". */
  translations: Record<Language, string | null>;
  category: string | null;
  prices: Record<Currency, number>;
  active: boolean;
};

/** What a client may send: only the name and prices are needed. */
export type ServiceBody = {
  name?: string;
  translations?: Partial<Record<Language, string | null>> | null;
  category?: string | null;
  prices?: Record<Currency, number>;
  active?: boolean;
};

/** Always all three languages, and a blank name means none. */
function cleanTranslations(given: ServiceBody['translations']): Service['translations'] {
  const clean = (language: Language): string | null => given?.[language]?.trim() || null;
  // Written out, so adding a language fails to compile until it is handled here.
  return { en: clean('en'), it: clean('it'), sq: clean('sq') };
}

/** For create and replace; the schema has already required `name` and `prices`. */
export function toService(body: ServiceBody & Pick<Service, 'name' | 'prices'>): Service {
  const { name, prices, category = null, active = true } = body;
  return { name, prices, category, active, translations: cleanTranslations(body.translations) };
}

/** For a partial update: only what was sent. */
export function toServiceChanges({ translations, ...rest }: ServiceBody): Partial<Service> {
  return { ...rest, ...(translations !== undefined && { translations: cleanTranslations(translations) }) };
}
