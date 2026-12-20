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
import { describe, filterAnswer, learnedNote, learnPersonal, noteValue, sealed } from './kisisel.mjs';

loadEnv();
startRun('servis');
const settings = config();
const { options } = parseArgs();
const store = path.join(os.tmpdir(), `heal-kit-${createHash('sha1').update(testsRoot).digest('hex').slice(0, 10)}`);
const recordSet = /^[\w-]+$/.test(process.env.HEAL_KAYIT ?? '') ? `${process.env.HEAL_KAYIT}-` : ''; // tools/neden.mjs keeps its own recording
const rawFile = path.join(store, `${recordSet}servis-cagrilari.jsonl`);

const ISO_DATE = /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:?\d{2})?)?$/;

if (options.kaydet) await record();
else if (typeof options.sor === 'string') await ask(options.sor);
else if (options.profil) {
  const calls = load();
  const scanned = await scan(calls);
  print(profile(calls), scanned);
}
else {
  console.error('Kullanım: node tools/servis.mjs --kaydet --etiket @sayfa | --profil [--uc <adres parçası>] | --sor "<soru>" [--uc <adres parçası>]');
  process.exit(2);
}

// ---------- record ----------

/** Lets the local model look for personal data fields the rules missed, before anything is shown. */
function scan(calls) {
  const fields = new Map();
  const visit = (value, at) => {
    if (Array.isArray(value)) value.forEach(item => visit(item, `${at}[]`));
    else if (value && typeof value === 'object') for (const [name, child] of Object.entries(value)) visit(child, at ? `${at}.${name}` : name);
    else if (value !== null && at) fields.set(at, [...(fields.get(at) ?? []), value]);
  };
  for (const call of calls) if (call.json !== undefined) visit(call.json, '');
  return learnPersonal([...fields.entries()].map(([path, values]) => ({ path, values })));
}

async function record() {
  if (typeof options.etiket !== 'string') {
    console.error('Kullanım: node tools/servis.mjs --kaydet --etiket @sayfa');
    process.exit(2);
  }
  mkdirSync(store, { recursive: true });
  rmSync(rawFile, { force: true });
  // The same run also records what the page looked like after each step (read by sayfa.mjs).
  const pagesFile = path.join(store, `${recordSet}sayfa-kayitlari.jsonl`);
  rmSync(pagesFile, { force: true });
  const command = [resolveTestCommand(settings.testCommand), `${settings.tagArgument}${options.etiket}`, '-Dheal.calls=true', `"-Dheal.calls.file=${rawFile}"`, `"-Dheal.pages.file=${pagesFile}"`, `-Dheal.testid=${settings.testIdAttribute}`, ...settings.extraTestArgs].join(' ');
  const result = spawnSync(command, { cwd: testsRoot, shell: true, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  runLog(`komut: ${command}\ncikis kodu: ${result.status}\n${result.stdout ?? ''}\n${result.stderr ?? ''}`, 'servis kaydi');
  if (!existsSync(rawFile)) {
    console.error('Servis çağrısı kaydedilmedi. Olası nedenler: ServiceCalls.java test projesinin hooks paketinde değil (glue yolu onu kapsamalı), '
      + 'bu etiketle senaryo yok, ya da testler tarayıcıyı açmadan düştü. Ayrıntı: node tools/rapor.mjs --log son');
    journal({ tool: 'servis', action: 'kaydet', status: 'no-file', exit: result.status });
    process.exit(1);
  }
  const calls = load();
  const scanned = await scan(calls);
  const profiled = profile(calls);
  console.log(`KAYIT: ${calls.length} çağrı, ${profiled.length} farklı uç (test koşusu ${result.status === 0 ? 'geçti' : 'düştü; kaydedilen çağrılar yine de kullanılabilir'})`);
  print(profiled, scanned);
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


function print(endpoints, scanned) {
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
  const note = scanned && learnedNote(scanned);
  if (note) console.log(`\n${note}`);
  console.log('\nTest kodunda: ServiceCalls.last("<adres parçası>").json() o anki cevabı verir; ekranı sabit değerle değil bu cevapla karşılaştırın.');
}

// ---------- ask the local model ----------

/** Values the answer of the model must not carry; see kisisel.mjs. */
function secretsOf(calls) {
  const bag = { secrets: new Set(), visible: new Set() };
  const hiddenByKey = new Map(profile(calls).map(endpoint => [endpoint.key, new Set(endpoint.fields.filter(field => field.hidden).map(field => field.path))]));
  for (const call of calls) {
    const hidden = hiddenByKey.get(call.key) ?? new Set();
    const visit = (value, at) => {
      if (Array.isArray(value)) value.forEach(item => visit(item, `${at}[]`));
      else if (value && typeof value === 'object') for (const [name, child] of Object.entries(value)) visit(child, at ? `${at}.${name}` : name);
      else noteValue(bag, value, hidden.has(at));
    };
    if (call.json !== undefined) visit(call.json, '');
  }
  return sealed(bag);
}


async function ask(question) {
  if (settings.service.askLocalLlm !== true) {
    console.error('Yerel modele soru sormak kapalı. Açmak için panelde "Veriyi yerel LLM yorumlasın" alanına evet yazın '
      + '(heal.config.json: service.askLocalLlm). Model servis cevaplarının tam değerlerini okur; yalnızca banka içinde çalışan bir model için açın.');
    process.exit(2);
  }
  if (!llmConfigured()) {
    console.error('Yerel LLM adresi tanımlı değil (panel: Yerel LLM adresi).');
    process.exit(2);
  }
  const calls = load().filter(call => call.json !== undefined);
  await scan(calls);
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
