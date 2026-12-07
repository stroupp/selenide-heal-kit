// What counts as personal data in values the kit shows to the assistant, and how it is cut out.
// Shared by the service answers (servis.mjs) and the table samples (db.mjs).
import { config } from './lib.mjs';

const settings = config();

// Personal data: what reaches or identifies a person outside the bank's own numbering. Customer, user
// and account numbers are internal keys and stay visible.
const PERSONAL = /(mail|e-?posta|phone|telefon|gsm|mobile|^cep|cepno|ceptel|fax|faks|iban|adres|address|tckn|^tc(no|kimlik)|kimlik|identity|nationalid|ssn|passport|pasaport|birth|do[gğ]um|password|parola|sifre|[sş]ifre|token|secret|kart(no|numara)|card(no|number)|^pan$|cvv|soyad|surname|isim)/i;
const PERSON_NAME = /^(first|last|full|middle|given|family|holder|owner|person|contact|customer|client|user|m[uü][sş]teri|kullan[ıi]c[ıi]|ki[sş]i|sahip)?_?(name|ad[ıi]?)$/i;
const PERSON_PARENT = /(customer|client|user|person|owner|holder|contact|m[uü][sş]teri|kullan[ıi]c[ıi]|ki[sş]i|sahip)/i;
const NOT_PERSONAL_END = /(type|tip|tipi|kod|kodu|code|status|durum|flag|currency|segment|count|adet)$/i;
const EMAIL = /[^\s@"<>]+@[^\s@"<>]+\.[a-z]{2,}/gi;
const IBAN = /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]){11,30}\b/g;
const PHONE = /(?<![\p{L}\p{N}])(?:(?:\+90|0090|0)[ -]?\(?5\d{2}\)?[ -]?\d{3}[ -]?\d{2}[ -]?\d{2}|\+\d{10,14}|5\d{2}[ -]\d{3}[ -]\d{2}[ -]?\d{2})(?![\p{L}\p{N}])/gu;
const DIGIT_RUN = /(?<![\p{L}\p{N}])\d(?:[ -]?\d){10,18}(?![\p{L}\p{N}])/gu;

function luhn(digits) {
  let sum = 0;
  for (let index = 0; index < digits.length; index++) {
    let digit = Number(digits[digits.length - 1 - index]);
    if (index % 2 === 1) digit = digit * 2 > 9 ? digit * 2 - 9 : digit * 2;
    sum += digit;
  }
  return sum % 10 === 0;
}

/** Turkish national id: 11 digits with two check digits. */
function nationalId(digits) {
  if (!/^[1-9]\d{10}$/.test(digits)) return false;
  const d = [...digits].map(Number);
  const odd = d[0] + d[2] + d[4] + d[6] + d[8];
  const even = d[1] + d[3] + d[5] + d[7];
  return (((odd * 7 - even) % 10) + 10) % 10 === d[9] && (odd + even + d[9]) % 10 === d[10];
}

/** A card number or a national id, told by its check digits and not by its length alone. */
function checkedNumber(run) {
  const digits = run.replace(/[ -]/g, '');
  return ((digits.length === 15 || digits.length === 16) && luhn(digits)) || nationalId(digits);
}

/** Replaces personal values inside a text; `keep` holds values that must stay. Returns the text and how many were cut. */
export function cutPersonal(text, keep = new Set()) {
  let cut = 0;
  const replace = (pattern, test) => {
    text = text.replace(pattern, found => {
      if (keep.has(found) || (test && !test(found))) return found;
      cut++;
      return '«gizli»';
    });
  };
  replace(EMAIL);
  replace(IBAN, found => found.replace(/\D/g, '').length >= 10);
  replace(PHONE);
  replace(DIGIT_RUN, checkedNumber);
  return { text, cut };
}
const LIST_LIMIT = 40;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:?\d{2})?)?$/;

function fieldName(pathText) {
  return pathText.replace(/\[\]/g, '').split('.').pop();
}

export function isHidden(pathText, values) {
  const name = fieldName(pathText);
  const listed = list => (list ?? []).some(item => item.toLowerCase() === name.toLowerCase());
  if (listed(settings.service.showFields)) return false;
  if (listed(settings.service.hideFields)) return true;
  if (!NOT_PERSONAL_END.test(name)) {
    if (PERSONAL.test(name)) return true;
    // "name" alone is a person only under a person: customer.name is, accounts[].name and branchName are not.
    const parent = pathText.replace(/\[\]/g, '').split('.').slice(-2, -1)[0] ?? '';
    if (PERSON_NAME.test(name) && (!/^(name|ad[ıi]?)$/i.test(name) || PERSON_PARENT.test(parent))) return true;
  }
  // Whatever the field is called: a value that is an e-mail, a phone, an IBAN, a card number or a national id.
  return values.some(value => cutPersonal(String(value)).cut > 0);
}

export function describe(at, field) {
  const types = [...field.types];
  const type = types.filter(item => item !== 'boş').join('|') || 'boş';
  const nullable = field.types.has('boş') ? ', boş olabilir' : '';
  const distinct = [...new Set(field.values)];
  const out = { path: at, type: type + nullable, hidden: false, text: '' };
  if (field.types.has('liste')) {
    const min = Math.min(...field.sizes);
    const max = Math.max(...field.sizes);
    out.text = `${min === max ? min : `${min}..${max}`} eleman`;
    return out;
  }
  if (field.types.has('nesne') || distinct.length === 0) return out;
  if (isHidden(at, distinct)) {
    out.hidden = true;
    const lengths = distinct.map(value => String(value).length);
    out.text = `GİZLİ (${distinct.length} farklı değer, uzunluk ${Math.min(...lengths)}..${Math.max(...lengths)})`;
    return out;
  }
  const shapeOnly = settings.service.values === 'shape';
  if (field.types.has('evet/hayır')) {
    out.text = `evet: ${field.values.filter(value => value === true).length}, hayır: ${field.values.filter(value => value === false).length}`;
  } else if (field.types.has('sayı')) {
    const numbers = field.values.filter(value => typeof value === 'number');
    out.text = shapeOnly ? `${distinct.length} farklı değer`
      : distinct.length <= LIST_LIMIT ? `değerler: ${distinct.sort((a, b) => a - b).join(', ')}` : `${Math.min(...numbers)} .. ${Math.max(...numbers)} (${distinct.length} farklı değer; ilk ${LIST_LIMIT}: ${distinct.slice(0, LIST_LIMIT).join(', ')})`;
  } else if (field.types.has('tarih')) {
    const sorted = distinct.map(String).sort();
    out.text = shapeOnly ? `${distinct.length} farklı değer` : `${sorted[0]} .. ${sorted.at(-1)}`;
  } else {
    // Not personal by name or by shape, so the values are shown: the meaning of a page is in them.
    const codeLike = distinct.every(value => String(value).length <= 60)
      && (distinct.length <= 12 || distinct.length <= field.values.length * 0.3);
    const shown = distinct.slice(0, LIST_LIMIT).map(value => (String(value).length > 80 ? `${String(value).slice(0, 80)}…` : String(value)));
    if (codeLike) out.text = `kod: ${distinct.sort().join(', ')}`;
    else if (shapeOnly) out.text = `metin, ${distinct.length} farklı değer`;
    else out.text = `${distinct.length} farklı değer${distinct.length > LIST_LIMIT ? `; ilk ${LIST_LIMIT}` : ''}: ${shown.join(' | ')}`;
  }
  return out;
}

/** Collects one value: into the secrets when its field is hidden, otherwise into the visible ones. */
export function noteValue(bag, value, hidden) {
  if (value === null || value === undefined || typeof value === 'boolean') return;
  (hidden ? bag.secrets : bag.visible).add(String(value));
  // The model may use one part of a hidden value: only the first name, only the street.
  if (hidden && typeof value === 'string') for (const word of value.split(/[\s,;]+/)) if (/^\p{L}{3,}$/u.test(word)) bag.secrets.add(word);
}

/**
 * Values an answer must not carry: everything in hidden fields. A value that a visible field also
 * carries (a type code 301 that happens to equal some hidden id) stays readable.
 */
export function sealed(bag) {
  return {
    secrets: [...bag.secrets].filter(value => value.length >= 3 && !bag.visible.has(value)).sort((a, b) => b.length - a.length),
    visible: bag.visible
  };
}

export function filterAnswer(text, { secrets, visible }) {
  let out = text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  let cut = 0;
  for (const secret of secrets) {
    // Whole values only: a hidden "Ali" must not cut the middle of another word, a hidden 301 not the middle of 13010.
    const escaped = secret.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, 'gu');
    const next = out.replace(pattern, '«gizli»');
    if (next !== out) cut++;
    out = next;
  }
  // Whatever field it came from: e-mails, phones, IBANs, card numbers and national ids, unless a visible field carries that value.
  const personal = cutPersonal(out, visible);
  return { text: personal.text, cut: cut + personal.cut };
}
