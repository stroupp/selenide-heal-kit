// What counts as personal data in values the kit shows to the assistant, and how it is cut out.
// Shared by the service answers (servis.mjs) and the table samples (db.mjs).
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { config, testsRoot } from './lib.mjs';
import { chat, llmConfigured, parseAnswer } from './llm.mjs';

const settings = config();
// What the local model decided about fields the rules did not catch: field path -> kind of personal data, or null.
// Kept outside the project folder; holds field names only, no values.
const learnedFile = path.join(os.tmpdir(), `heal-kit-${createHash('sha1').update(testsRoot).digest('hex').slice(0, 10)}`, 'kisisel-alanlar.json');
let learned = {};
try { learned = JSON.parse(readFileSync(learnedFile, 'utf8')); } catch { /* nothing learned yet */ }

// Personal data: what reaches or identifies a person outside the bank's own numbering. Customer, user
// and account numbers are internal keys and stay visible.
const PERSONAL = /(mail|e-?posta|phone|telefon|gsm|mobile|^cep|cepno|ceptel|fax|faks|iban|adres|address|tckn|^tc(no|kimlik)|kimlik|identity|nationalid|vkn|vergi_?(no|numara)|tax_?(no|id|number)|ssn|ehliyet|passport|pasaport|birth|do[gğ]um|password|parola|sifre|[sş]ifre|token|secret|kart(no|numara)|card(no|number)|^pan$|cvv|soyad|surname|isim)/i;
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
export function cutPersonal(text, keep = new Set(), checkedNumbers = true) {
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
  if (checkedNumbers) replace(DIGIT_RUN, checkedNumber);
  return { text, cut };
}
const LIST_LIMIT = 40;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:?\d{2})?)?$/;

function fieldName(pathText) {
  return pathText.replace(/\[\]/g, '').split('.').pop();
}

/** Personal by the built-in rules: the name of the field, or the shape of its values. */
function ruleHidden(pathText, values) {
  const name = fieldName(pathText);
  if (!NOT_PERSONAL_END.test(name)) {
    if (PERSONAL.test(name)) return true;
    // "name" alone is a person only under a person: customer.name is, accounts[].name and branchName are not.
    const parent = pathText.replace(/\[\]/g, '').split('.').slice(-2, -1)[0] ?? '';
    if (PERSON_NAME.test(name) && (!/^(name|ad[ıi]?)$/i.test(name) || PERSON_PARENT.test(parent))) return true;
  }
  // Whatever the field is called: a value that is an e-mail, a phone or an IBAN.
  if (values.some(value => cutPersonal(String(value), new Set(), false).cut > 0)) return true;
  // Card numbers and national ids are told by check digits. One value in a hundred passes by chance,
  // so the field counts only when most of its values pass: a column of internal 11 digit numbers stays visible.
  const passing = values.filter(value => checkedNumber(String(value))).length;
  return values.length > 0 && passing >= Math.max(1, Math.ceil(values.length * 0.8));
}

/** Why a field is hidden: 'liste' (the user's list), 'kural' (built-in rules), 'model: <kind>' (the local model), or undefined. */
function hiddenReason(pathText, values) {
  const name = fieldName(pathText);
  const listed = list => (list ?? []).some(item => item.toLowerCase() === name.toLowerCase());
  if (listed(settings.service.showFields)) return undefined;
  if (listed(settings.service.hideFields)) return 'liste';
  if (ruleHidden(pathText, values)) return 'kural';
  // The model is not asked about codes and states, and an old answer about one does not count.
  if (learned[pathText] && !NOT_PERSONAL_END.test(name)) return `model: ${learned[pathText]}`;
  return undefined;
}

export function isHidden(pathText, values) {
  return hiddenReason(pathText, values) !== undefined;
}

/**
 * Lets the local model find personal data the rules missed. `fields` is [{ path, values }]. The model
 * sees each field's name and three sample values and names the ones that hold personal data; the
 * decision is remembered per field, so each field is asked about once. Does nothing unless the user
 * allowed the local model to read values (service.askLocalLlm). Returns what was added, for the caller to report.
 */
export async function learnPersonal(fields) {
  if (settings.service.askLocalLlm !== true || !llmConfigured()) return { asked: 0, added: [] };
  const open = [];
  for (const field of fields) {
    const values = [...new Set(field.values.filter(value => value !== null && typeof value !== 'boolean'))];
    const name = fieldName(field.path);
    if (values.length === 0 || field.path in learned || NOT_PERSONAL_END.test(name) || hiddenReason(field.path, values) !== undefined) continue;
    if ((settings.service.showFields ?? []).some(item => item.toLowerCase() === name.toLowerCase())) continue;
    open.push({ path: field.path, samples: values.slice(0, 3).map(value => (String(value).length > 40 ? `${String(value).slice(0, 40)}…` : String(value))) });
  }
  const added = [];
  let problem;
  for (let start = 0; start < open.length; start += 50) {
    const batch = open.slice(start, start + 50);
    const messages = [
      {
        role: 'system',
        content: 'Bir bankanın test ekibine yardım ediyorsun. Sana numaralı alanlar verilecek: alanın adı ve birkaç örnek değeri. Hangi alanların KİŞİSEL VERİ taşıdığını bul. '
          + 'Kişisel veri: kişinin adı ya da soyadı, anne/baba adı, telefon, e-posta, IBAN, açık adres, T.C. kimlik no, vergi kimlik no, pasaport ya da ehliyet no, kart numarası, doğum tarihi ya da yeri, parola. '
          + 'Kişisel veri DEĞİL: müşteri no, kullanıcı no ya da kodu, sicil, hesap no, şube, ürün, tip, kod, durum, bayrak, tutar, oran, işlem ya da kayıt tarihi, kurum/şube/ürün adı, sabit açıklama ve etiketler. '
          + 'Yalnızca adı ya da değerleri açıkça kişisel veri gösteren alanları say. Sadece JSON yaz: {"kisisel":[{"no":<alan numarası>,"tur":"<ad|telefon|e-posta|iban|adres|kimlik no|vergi no|kart no|doğum|parola|diğer>"}]}. Hiçbiri kişisel değilse {"kisisel":[]}.'
      },
      { role: 'user', content: batch.map((field, index) => `${index + 1}. ${field.path} → ${field.samples.map(sample => JSON.stringify(sample)).join(', ')}`).join('\n') }
    ];
    const answer = await chat(messages, { title: 'kisisel veri siniflandirma', timeoutMs: 120000, logRequest: `(${batch.length} alan; ornek degerler kayda yazilmadi)`, logResponse: false });
    const list = answer.ok ? parseAnswer(answer.content).json?.kisisel : undefined;
    if (!Array.isArray(list)) {
      problem = answer.ok ? 'cevap beklenen biçimde değil' : (answer.hint ?? `HTTP ${answer.status}`);
      break;
    }
    for (const field of batch) learned[field.path] = null;
    for (const item of list) {
      const field = batch[Number(item?.no) - 1];
      if (!field) continue;
      learned[field.path] = String(item.tur ?? 'diğer').replace(/[^\p{L} -]/gu, '').slice(0, 20) || 'diğer';
      added.push({ path: field.path, kind: learned[field.path] });
    }
  }
  if (open.length > 0 && !problem) {
    try {
      mkdirSync(path.dirname(learnedFile), { recursive: true });
      writeFileSync(learnedFile, `${JSON.stringify(learned, null, 1)}\n`, 'utf8');
    } catch { /* decisions then last for this run only */ }
  }
  return { asked: open.length, added, problem };
}

/** One line for the profile output about what the local model did, or undefined. */
export function learnedNote(result) {
  if (result.problem) return `Not: yerel model kişisel veri taramasını yapamadı (${result.problem}); yalnızca yerleşik kurallar uygulandı.`;
  if (result.added.length > 0) return `Yerel model ${result.added.length} alanı daha kişisel veri saydı: ${result.added.map(item => `${fieldName(item.path)} (${item.kind})`).join(', ')}. Yanlışsa alan adını panelde "her zaman görünecek alanlar"a yazın.`;
  return undefined;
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
  const reason = hiddenReason(at, distinct);
  if (reason !== undefined) {
    out.hidden = true;
    const lengths = distinct.map(value => String(value).length);
    out.text = `GİZLİ (${reason.startsWith('model') ? `yerel ${reason}; ` : ''}${distinct.length} farklı değer, uzunluk ${Math.min(...lengths)}..${Math.max(...lengths)})`;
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
