// Waluta wycen i cenników (ustawienie montażysty). PLN zostaje jak dotąd: „zł” / „зл” / „PLN” z tłumaczeń.
import { store } from './store.js';
import { t, LOC } from './i18n.js';

export const CURRENCIES = [['PLN', 'zł (PLN)'], ['EUR', '€ (EUR)'], ['GBP', '£ (GBP)'], ['UAH', '₴ (UAH)'], ['USD', '$ (USD)']];
const SYM = { EUR: '€', GBP: '£', UAH: '₴', USD: '$' };

export const currency = () => (SYM[store.settings?.currency] ? store.settings.currency : 'PLN');

/** Znak waluty: „zł” (przetłumaczone) albo €, £, ₴, $. */
export const curSym = () => (currency() === 'PLN' ? t("zł") : SYM[currency()]);

/** Jednostka ceny, np. „zł/m²”, „£/m²”. */
export const perUnit = (unit) => (currency() === 'PLN' ? t("zł/{0}", unit) : `${SYM[currency()]}/${unit}`);

/** Kwota z walutą, dwa miejsca po przecinku, w języku bieżącego tekstu (aplikacji albo dokumentu). */
export function money(x) {
  const v = Number(x || 0);
  const c = currency();
  if (c === 'PLN') return t("{0} zł", v.toLocaleString(LOC(), { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
  return new Intl.NumberFormat(LOC(), { style: 'currency', currency: c, currencyDisplay: 'narrowSymbol', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v);
}
