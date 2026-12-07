#!/usr/bin/env node
// Service answers of a page, for business rules that depend on what a service returns.
//
//   node tools/servis.mjs --kaydet --etiket @page
//       Runs the scenarios with that tag while the test project's ServiceCalls class records every
//       service call of the page, then prints the profile.
//   node tools/servis.mjs --profil [--uc <part of the address>]
//       The profile of the last recording: per call the field names, types, list sizes, the values
//       of code-like fields, number and date ranges. Identity-like fields are hidden.
//   node tools/servis.mjs --sor "<question>" [--uc <part of the address>]
//       Asks the LOCAL model a question about the recorded answers. The model reads the full values;
//       its answer is filtered (hidden values are cut out) before it is printed.
//       Needs "service.askLocalLlm": true in heal.config.json and HEAL_LLM_ENDPOINT.
//
// The recorded answers hold real values. They are kept outside the project folder (in the temp
// folder of the user) and are never printed, logged or put into a report by this tool.

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { config, journal, loadEnv, parseArgs, resolveTestCommand, runLog, startRun, testsRoot } from './lib.mjs';
import { chat, llmConfigured } from './llm.mjs';

loadEnv();
startRun('servis');
const settings = config();
const { options } = parseArgs();
const store = path.join(os.tmpdir(), `heal-kit-${createHash('sha1').update(testsRoot).digest('hex').slice(0, 10)}`);
const rawFile = path.join(store, 'servis-cagrilari.jsonl');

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
function cutPersonal(text, keep = new Set()) {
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

if (options.kaydet) record();
else if (typeof options.sor === 'string') await ask(options.sor);
else if (options.profil) print(profile(load()));
else {
  console.error('Kullanım: node tools/servis.mjs --kaydet --etiket @sayfa | --profil [--uc <adres parçası>] | --sor "<soru>" [--uc <adres parçası>]');
  process.exit(2);
}

// ---------- record ----------

function record() {
  if (typeof options.etiket !== 'string') {
    console.error('Kullanım: node tools/servis.mjs --kaydet --etiket @sayfa');
    process.exit(2);
  }
  mkdirSync(store, { recursive: true });
  rmSync(rawFile, { force: true });
  const command = [resolveTestCommand(settings.testCommand), `${settings.tagArgument}${options.etiket}`, '-Dheal.calls=true', `"-Dheal.calls.file=${rawFile}"`, ...settings.extraTestArgs].join(' ');
  const result = spawnSync(command, { cwd: testsRoot, shell: true, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  runLog(`komut: ${command}\ncikis kodu: ${result.status}\n${result.stdout ?? ''}\n${result.stderr ?? ''}`, 'servis kaydi');
  if (!existsSync(rawFile)) {
    console.error('Servis çağrısı kaydedilmedi. Olası nedenler: ServiceCalls.java test projesinin hooks paketinde değil (glue yolu onu kapsamalı), '
      + 'bu etiketle senaryo yok, ya da testler tarayıcıyı açmadan düştü. Ayrıntı: node tools/rapor.mjs --log son');
    journal({ tool: 'servis', action: 'kaydet', status: 'no-file', exit: result.status });
    process.exit(1);
  }
  const calls = load();
  const profiled = profile(calls);
  console.log(`KAYIT: ${calls.length} çağrı, ${profiled.length} farklı uç (test koşusu ${result.status === 0 ? 'geçti' : 'düştü; kaydedilen çağrılar yine de kullanılabilir'})`);
  print(profiled);
  journal({ tool: 'servis', action: 'kaydet', status: 'ok', calls: calls.length, endpoints: profiled.length, exit: result.status });
}

/** Every recorded call, with its JSON answer parsed. */
function load() {
  if (!existsSync(rawFile)) {
    console.error('Kayıt yok. Önce: node tools/servis.mjs --kaydet --etiket @sayfa');
    process.exit(1);
  }
  const calls = [];
  for (const line of readFileSync(rawFile, 'utf8').split(/\r?\n/).filter(Boolean)) {
    let entry;
    try { entry = JSON.parse(line); } catch { continue; }
    for (const call of entry.calls ?? []) {
      let json;
      try { json = call.body ? JSON.parse(call.body) : undefined; } catch { /* cut off or not JSON */ }
      calls.push({ ...call, json, key: `${call.method} ${endpointOf(call.url)}` });
    }
  }
  const part = typeof options.uc === 'string' ? options.uc.toLowerCase() : undefined;
  return part ? calls.filter(call => call.url.toLowerCase().includes(part)) : calls;
}

/** Address without host and query; numbers and long ids in the path become {id}. */
function endpointOf(url) {
  const pathOnly = url.replace(/^[a-z]+:\/\/[^/]+/i, '').split(/[?#]/)[0];
  return pathOnly.split('/').map(part => (/^\d+$/.test(part) || /^[0-9a-f-]{16,}$/i.test(part) || (part.length > 24 && /\d/.test(part)) ? '{id}' : part)).join('/') || '/';
}

// ---------- profile ----------

function fieldName(pathText) {
  return pathText.replace(/\[\]/g, '').split('.').pop();
}

function isHidden(pathText, values) {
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

function profile(calls) {
  const endpoints = new Map();
  for (const call of calls) {
    if (!endpoints.has(call.key)) endpoints.set(call.key, { key: call.key, count: 0, statuses: new Set(), fields: new Map(), noBody: 0 });
    const endpoint = endpoints.get(call.key);
    endpoint.count++;
    endpoint.statuses.add(call.status);
    if (call.json === undefined) {
      endpoint.noBody++;
      continue;
    }
    const visit = (value, at) => {
      const field = endpoint.fields.get(at) ?? { types: new Set(), values: [], sizes: [] };
      endpoint.fields.set(at, field);
      if (Array.isArray(value)) {
        field.types.add('liste');
        field.sizes.push(value.length);
        value.forEach(item => visit(item, `${at}[]`));
      } else if (value && typeof value === 'object') {
        field.types.add('nesne');
        for (const [name, child] of Object.entries(value)) visit(child, at ? `${at}.${name}` : name);
      } else {
        field.types.add(value === null ? 'boş' : typeof value === 'number' ? 'sayı' : typeof value === 'boolean' ? 'evet/hayır' : ISO_DATE.test(value) ? 'tarih' : 'metin');
        if (value !== null) field.values.push(value);
      }
    };
    visit(call.json, '');
  }
  return [...endpoints.values()].map(endpoint => ({
    key: endpoint.key,
    count: endpoint.count,
    statuses: [...endpoint.statuses].sort(),
    noBody: endpoint.noBody,
    fields: [...endpoint.fields.entries()].filter(([at]) => at !== '').map(([at, field]) => describe(at, field))
  }));
}

function describe(at, field) {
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

function print(endpoints) {
  if (endpoints.length === 0) {
    console.log('Kayıtta servis çağrısı yok (ya da --uc ile verilen adres parçası hiçbirine uymuyor).');
    return;
  }
  console.log(`SERVİS PROFİLİ (seviye: ${settings.service.values === 'shape' ? 'yalnızca şekil' : 'maskeli'}; kişisel veri alanları gizlidir: ad, telefon, e-posta, IBAN, adres, kimlik ve kart no)`);
  for (const endpoint of endpoints) {
    console.log(`\n${endpoint.key}   (${endpoint.count} çağrı, durum ${endpoint.statuses.join(', ')}${endpoint.noBody ? `, ${endpoint.noBody} cevap JSON değil` : ''})`);
    const width = Math.min(44, Math.max(...endpoint.fields.map(field => field.path.length), 4));
    for (const field of endpoint.fields) {
      console.log(`  ${field.path.padEnd(width)}  ${field.type.padEnd(12)} ${field.text}`);
    }
  }
  console.log('\nTest kodunda: ServiceCalls.last("<adres parçası>").json() o anki cevabı verir; ekranı sabit değerle değil bu cevapla karşılaştırın.');
}

// ---------- ask the local model ----------

/**
 * Values the answer of the model must not carry: everything in hidden fields. A value that a visible
 * field also carries (a type code 301 that happens to equal some hidden id) stays readable, because
 * the profile shows it anyway.
 */
function secretsOf(calls) {
  const secrets = new Set();
  const visible = new Set();
  const hiddenByKey = new Map(profile(calls).map(endpoint => [endpoint.key, new Set(endpoint.fields.filter(field => field.hidden).map(field => field.path))]));
  for (const call of calls) {
    const hidden = hiddenByKey.get(call.key) ?? new Set();
    const visit = (value, at) => {
      if (Array.isArray(value)) value.forEach(item => visit(item, `${at}[]`));
      else if (value && typeof value === 'object') for (const [name, child] of Object.entries(value)) visit(child, at ? `${at}.${name}` : name);
      else if (value !== null && typeof value !== 'boolean') {
        (hidden.has(at) ? secrets : visible).add(String(value));
        // The model may use one part of a hidden value: only the first name, only the street.
        if (hidden.has(at) && typeof value === 'string') for (const word of value.split(/[\s,;]+/)) if (/^\p{L}{3,}$/u.test(word)) secrets.add(word);
      }
    };
    if (call.json !== undefined) visit(call.json, '');
  }
  return {
    secrets: [...secrets].filter(value => value.length >= 3 && !visible.has(value)).sort((a, b) => b.length - a.length),
    visible
  };
}

function filterAnswer(text, { secrets, visible }) {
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

async function ask(question) {
  if (settings.service.askLocalLlm !== true) {
    console.error('Yerel modele soru sormak kapalı. Açmak için panelde "Servis verisini yerel LLM yorumlasın" alanına evet yazın '
      + '(heal.config.json: service.askLocalLlm). Model servis cevaplarının tam değerlerini okur; yalnızca banka içinde çalışan bir model için açın.');
    process.exit(2);
  }
  if (!llmConfigured()) {
    console.error('Yerel LLM adresi tanımlı değil (panel: Yerel LLM adresi).');
    process.exit(2);
  }
  const calls = load().filter(call => call.json !== undefined);
  if (calls.length === 0) {
    console.error('Kayıtta JSON cevabı olan çağrı yok.');
    process.exit(1);
  }
  // One answer per endpoint, the largest first, within the character budget.
  const budget = Number(settings.service.llmChars) || 12000;
  const perEndpoint = new Map();
  for (const call of calls) {
    if (!perEndpoint.has(call.key) || call.body.length > perEndpoint.get(call.key).body.length) perEndpoint.set(call.key, call);
  }
  let used = 0;
  const parts = [];
  for (const call of perEndpoint.values()) {
    const room = budget - used;
    if (room < 400) break;
    const body = JSON.stringify(call.json);
    parts.push(`### ${call.key} (status ${call.status})\n${body.length > room ? `${body.slice(0, room)} ...(kesildi)` : body}`);
    used += Math.min(body.length, room);
  }
  const messages = [
    {
      role: 'system',
      content: 'Bir test mühendisine yardım ediyorsun. Sana bir sayfanın çağırdığı servislerin JSON cevapları verilecek. '
        + 'Soruyu yalnızca bu veriye dayanarak, Türkçe ve kısa cevapla. Alanlara adlarıyla, kodlara değerleriyle değin; sayıları ve '
        + 'kaç kayıtta görüldüğünü söyle. Tip, kod, durum, bayrak gibi kişisel olmayan değerleri geldiği gibi yaz (tip 301 geldiyse "301" de, yuvarlama ya da açıklamayla değiştirme). Müşteri no, kullanıcı no, hesap no gibi iç numaralar da kişisel veri değildir, gerekirse yaz. Kişi adı, telefon, e-posta, IBAN, adres, kimlik no, kart no ve doğum tarihi gibi değerleri ASLA yazma; '
        + 'gerekirse "1. kayıt", "bloke olan kayıt" gibi anlat. Veride olmayan bir şeyi tahmin etme; emin değilsen "veriden anlaşılmıyor" de.'
    },
    { role: 'user', content: `Soru: ${question}\n\nServis cevapları:\n${parts.join('\n\n')}` }
  ];
  const answer = await chat(messages, { title: 'servis yorumu', timeoutMs: 180000, logRequest: `soru: ${question}\n(servis verisi kayda yazilmadi; ${parts.length} uc, ${used} karakter)`, logResponse: false });
  if (!answer.ok) {
    console.error(`Yerel model cevap vermedi: ${answer.hint ?? `HTTP ${answer.status}`}`);
    journal({ tool: 'servis', action: 'sor', status: 'failed' });
    process.exit(1);
  }
  const filtered = filterAnswer(answer.content, secretsOf(calls));
  console.log(`YEREL MODELİN YORUMU (${parts.length} uç okundu${used >= budget - 400 ? ', veri bütçeye sığmadığı için kesildi' : ''}${filtered.cut ? `; ${filtered.cut} gizli değer cevaptan çıkarıldı` : ''})`);
  console.log(filtered.text);
  console.log('\nNot: bu bir modelin yorumudur. Kural olarak yazmadan önce koddaki karşılığını bulun ya da kullanıcıya doğrulatın.');
  journal({ tool: 'servis', action: 'sor', status: 'ok', endpoints: parts.length, chars: used, cut: filtered.cut, ms: answer.ms });
}
