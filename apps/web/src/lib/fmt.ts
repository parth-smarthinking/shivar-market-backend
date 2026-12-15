import { MR } from './mr';
export type Lang = 'mr' | 'en';
const DV = '०१२३४५६७८९';
export const PRODUCTS: Record<string, { en: string; mr: string; c: string; emoji: string }> = {
  ON: { en: 'Red onion', mr: 'लाल कांदा', c: '#C8285F', emoji: '🧅' },
  ONB: { en: 'Red onion (B)', mr: 'लाल कांदा (ब)', c: '#C8285F', emoji: '🧅' },
  TO: { en: 'Tomato', mr: 'टोमॅटो', c: '#E5533D', emoji: '🍅' },
  MZ: { en: 'Yellow maize', mr: 'पिवळा मका', c: '#E3A21A', emoji: '🌽' },
};
export const VILLAGES: Record<string, { en: string; mr: string }> = { PIM: { en: 'Pimpali', mr: 'पिंपळी' }, DOR: { en: 'Dorlewadi', mr: 'डोर्लेवाडी' } };
export const MARKETS: Record<string, { en: string; mr: string }> = { BAR: { en: 'Baramati APMC', mr: 'बारामती बाजार समिती' }, PUN: { en: 'Pune APMC', mr: 'पुणे बाजार समिती' } };
export const ROLES: Record<string, string> = { visitor: 'Visitor', farmer: 'Farmer', buyer: 'Verified buyer', gp: 'GP operator', admin: 'Project admin' };
const MON = { en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], mr: ['जाने', 'फेब्रु', 'मार्च', 'एप्रि', 'मे', 'जून', 'जुलै', 'ऑग', 'सप्टें', 'ऑक्टो', 'नोव्हें', 'डिसें'] };

export function makeFmt(lang: Lang) {
  const t = (k: string) => (lang === 'mr' && MR[k]) || k;
  const L = (en: string, mr: string) => (lang === 'mr' ? mr : en);
  const dig = (s: string | number) => (lang === 'mr' ? String(s).replace(/[0-9]/g, (d) => DV[+d]) : String(s));
  const nf = (n: number | string | null | undefined, md = 2) =>
    n === null || n === undefined || n === '' ? '—' : dig(new Intl.NumberFormat('en-IN', { maximumFractionDigits: md }).format(Number(n)));
  const rs = (n: number | string | null | undefined) => (n === null || n === undefined ? '—' : '₹' + nf(n));
  const q = (v: number | string | null | undefined) => nf(v, 4) + ' ' + t('q');
  const dl = (d: string) => { const [, m, dd] = d.split('-'); return dig(+dd) + ' ' + MON[lang][+m - 1]; };
  const tm = (iso: string | null | undefined) => (iso ? dig(iso.slice(11, 16)) : '—');
  const pn = (c: string) => (PRODUCTS[c] ? PRODUCTS[c][lang] : c);
  const vn = (c: string) => (VILLAGES[c] ? VILLAGES[c][lang] : c);
  const mn = (c: string) => (MARKETS[c] ? MARKETS[c][lang] : c);
  const nm = (u: { nameEn?: string; nameMr?: string } | null | undefined) => (u ? (lang === 'mr' ? u.nameMr : u.nameEn) ?? '' : '');
  return { lang, t, L, dig, nf, rs, q, dl, tm, pn, vn, mn, nm };
}
export type Fmt = ReturnType<typeof makeFmt>;
export const normDigits = (s: string) => String(s ?? '').replace(/[०-९]/g, (d) => String(DV.indexOf(d))).replace(/,/g, '').trim();
