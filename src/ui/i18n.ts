// Slovenian is the source language of every text in the app. English is shown by translating the finished page:
// exact phrases come from the dictionary (src/ui/en.ts), month and weekday names and some patterns by rules.
// Text that has no entry stays Slovenian (never blank). Switching back restores the original text.
import { EN } from './en';
import { getPrefs } from './prefs';

const MONTHS: [string, string][] = [['januar', 'January'], ['februar', 'February'], ['marec', 'March'], ['april', 'April'], ['maj', 'May'], ['junij', 'June'], ['julij', 'July'], ['avgust', 'August'], ['september', 'September'], ['oktober', 'October'], ['november', 'November'], ['december', 'December']];
const DAYS: [string, string][] = [['ponedeljek', 'Monday'], ['torek', 'Tuesday'], ['sreda', 'Wednesday'], ['četrtek', 'Thursday'], ['petek', 'Friday'], ['sobota', 'Saturday'], ['nedelja', 'Sunday']];
const SHORT: [string, string][] = [['Pon', 'Mon'], ['Tor', 'Tue'], ['Sre', 'Wed'], ['Čet', 'Thu'], ['Pet', 'Fri'], ['Sob', 'Sat'], ['Ned', 'Sun']];

const RULES: [RegExp, (...m: string[]) => string][] = [
  // Role lists of an account, e.g. "Urejevalec enote (stara vloga) (EZP, MK), Zaposleni".
  [/^(Vodja urnika|Vodja UC|Urejevalec enote \(stara vloga\)(?: \([A-Z, ]+\))?|Zaposleni \(krožeči\)|Zaposleni)(?:, (.+))?$/, (_, head, rest) => `${head.replace('Urejevalec enote (stara vloga)', 'Unit editor (legacy role)').replace(/^Vodja urnika$/, 'Schedule manager').replace(/^Vodja UC$/, 'Head of the emergency centre').replace(/^Zaposleni \(krožeči\)$/, 'Staff (rotating)').replace(/^Zaposleni$/, 'Staff')}${rest ? `, ${translate(rest)}` : ''}`],
  [/^(Bolniška|Menjave za potrditev|Vse menjave|Obvestila) \((\d+)\)$/, (_, w, n) => `${translate(w)} (${n})`],
  [/^Naslednja izmena: (.+)$/, (_, r) => `Next shift: ${translate(r)}`],
  [/^Koledar želja, (.+)$/, (_, r) => `Wish calendar, ${translate(r)}`],
  [/^Plačilna lista za (.+) \(vključno z morebitnim PDF\) bo izbrisana\. Tega ni mogoče razveljaviti\.$/, (_, m) => `The payslip for ${translate(m)} (including any PDF) will be deleted. This cannot be undone.`],
  [/^še (\d+) dni?$/, (_, n) => `${n} days left`],
  [/^še (\d+) dan$/, () => '1 day left'],
  [/^čez (\d+) dni$/, (_, n) => `in ${n} days`],
  [/^(\d+) mes\.$/, (_, n) => `${n} mo.`],
  [/^(\d+) dni$/, (_, n) => `${n} days`],
  [/^(\d+) mesecev$/, (_, n) => `${n} months`],
  [/^Rok (.+) · (.+)$/, (_, d, rest) => `Deadline ${d} · ${translate(rest)}`],
  [/^Neprebrano: (\d+)$/, (_, n) => `Unread: ${n}`],
  [/^(\d+) izmen do obveze$/, (_, n) => `${n} shifts to go`],
  [/^Dodaj (.+)$/, (_, m) => `Add ${translate(m)}`],
  [/^Za (.+) še ni plačilne liste\. Naloži PDF ali vnesi zneske spodaj\.$/, (_, m) => `No payslip for ${translate(m)} yet. Upload a PDF or enter the amounts below.`],
  [/^Zneski za (.+)$/, (_, m) => `Amounts for ${translate(m)}`],
  [/^Uredi:? (\S+(?: \d+)?)$/, (_, n) => `Edit ${n}`],
  [/^Izbriši (\S+)$/, (_, n) => `Delete ${n}`],
  [/^Kdo dela,? (.+)$/, (_, d) => `Who works ${translate(d)}`],
  [/^Odpri oddajo: (.+)$/, (_, n) => `Open submission: ${n}`],
  [/^([A-ZČŠŽ0-9]{1,5}): (.+)$/, (_, c, rest) => `${c}: ${translate(rest)}`],
  [/^EZ[BP]: ([A-ZČŠŽ0-9]{1,5}) \((.+)\)$/, (m, c, rest) => `${m.slice(0, 3)}: ${c} (${translate(rest)})`],
  [/^(Dobro jutro|Dober dan|Dober večer), (.+)\.$/, (_, g, n) => `${translate(g)}, ${n}.`],
  [/^(\d+) izmen$/, (_, n) => `${n} shifts`],
  [/^(\d+) skupnih izmen$/, (_, n) => `${n} shared shifts`],
  [/^(\d+) oseb$/, (_, n) => `${n} people`],
  [/^Tema: (.+)$/, (_, n) => `Theme: ${translate(n)}`],
  [/^Moj profil: (.+)$/, (_, n) => `My profile: ${n}`],
];

function translateWords(s: string): string {
  let out = s;
  for (const [sl, en] of MONTHS) out = out.replace(new RegExp(`(?<![\\p{L}])${sl}(?![\\p{L}])`, 'giu'), en);
  for (const [sl, en] of DAYS) out = out.replace(new RegExp(`(?<![\\p{L}])${sl}(?![\\p{L}])`, 'gu'), en);
  for (const [sl, en] of SHORT) out = out.replace(new RegExp(`(?<![\\p{L}])${sl}(?![\\p{L}])`, 'gu'), en);
  return out;
}

/** English for one Slovenian text; the text itself when nothing matches. Surrounding whitespace is kept. */
export function translate(sl: string): string {
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(sl)!;
  const core = m[2];
  if (!core) return sl;
  const exact = EN[core];
  if (exact !== undefined) return m[1] + exact + m[3];
  if (core.includes(' · ')) return m[1] + core.split(' · ').map(translate).join(' · ') + m[3];
  for (const [re, fn] of RULES) { const r = re.exec(core); if (r) return m[1] + fn(...r) + m[3]; }
  const words = translateWords(core);
  return m[1] + words + m[3];
}

/** For text written in code, e.g. t('Moj urnik'). */
export const t = (sl: string) => (getPrefs().lang === 'en' ? translate(sl) : sl);

// ---------- page translator ----------
const ATTRS = ['aria-label', 'title', 'placeholder'] as const;
const textState = new WeakMap<Text, { sl: string; shown: string }>();
const SKIP = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'CODE']);
let observer: MutationObserver | null = null;

function setText(n: Text, en: boolean) {
  const st = textState.get(n);
  const sl = st && st.shown === n.nodeValue ? st.sl : n.nodeValue ?? '';
  const shown = en ? translate(sl) : sl;
  if (shown !== n.nodeValue) n.nodeValue = shown;
  textState.set(n, { sl, shown });
}
function setAttrs(el: Element, en: boolean) {
  for (const a of ATTRS) {
    const v = el.getAttribute(a); if (v === null) continue;
    const key = `data-sl-${a}`;
    const prevSl = el.getAttribute(key), prevShown = el.getAttribute(`data-en-${a}`);
    const sl = prevSl !== null && prevShown === v ? prevSl : v;
    const shown = en ? translate(sl) : sl;
    if (shown !== v) el.setAttribute(a, shown);
    el.setAttribute(key, sl); el.setAttribute(`data-en-${a}`, shown);
  }
}
function walk(root: Node, en: boolean) {
  if (root.nodeType === Node.TEXT_NODE) { if (!SKIP.has(root.parentElement?.tagName ?? '')) setText(root as Text, en); return; }
  if (root.nodeType !== Node.ELEMENT_NODE) return;
  const el = root as Element;
  setAttrs(el, en);
  if (SKIP.has(el.tagName)) return;
  const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, { acceptNode: (n) => (n.nodeType === 1 && SKIP.has((n as Element).tagName) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
  let n: Node | null = tw.nextNode();
  while (n) { if (n.nodeType === 3) setText(n as Text, en); else setAttrs(n as Element, en); n = tw.nextNode(); }
}

/** Starts the page translator; it follows the language preference. Call once. */
export function startTranslator(onLang: (cb: () => void) => void) {
  const run = () => {
    const en = getPrefs().lang === 'en';
    observer?.disconnect();
    walk(document.body, en);
    observer?.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: [...ATTRS] });
  };
  observer = new MutationObserver((records) => {
    const en = getPrefs().lang === 'en';
    observer!.disconnect();
    for (const r of records) {
      if (r.type === 'childList') r.addedNodes.forEach((n) => walk(n, en));
      else if (r.type === 'characterData') setText(r.target as Text, en);
      else if (r.type === 'attributes') setAttrs(r.target as Element, en);
    }
    observer!.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: [...ATTRS] });
  });
  onLang(run);
  run();
}
