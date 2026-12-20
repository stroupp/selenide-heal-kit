#!/usr/bin/env node
// What the page looked like while a scenario ran. The recording is made by the same run that records
// the service answers (node tools/servis.mjs --kaydet --etiket @page): after each step the test hook
// writes an outline of the page (elements with a test id, controls, texts; shadow roots included).
//
//   node tools/sayfa.mjs --profil                 the different screens the run went through, as outlines
//   node tools/sayfa.mjs --profil --ekran 2       one screen in full
//   node tools/sayfa.mjs --sor "<question>" [--ekran 2]
//       The local model reads the outlines and answers; only its filtered answer is printed.
//
// Personal data is cut from the outlines by the same rules as service answers (kisisel.mjs).
// The raw recording is kept outside the project folder.

import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cutPersonal, filterAnswer, isHidden, learnedNote, learnPersonal, noteValue, sealed } from './kisisel.mjs';
import { config, journal, loadEnv, parseArgs, startRun, testsRoot } from './lib.mjs';
import { chat, llmConfigured } from './llm.mjs';

loadEnv();
startRun('sayfa');
const settings = config();
const { options } = parseArgs();
const rawFile = path.join(os.tmpdir(), `heal-kit-${createHash('sha1').update(testsRoot).digest('hex').slice(0, 10)}`, `${/^[\w-]+$/.test(process.env.HEAL_KAYIT ?? '') ? `${process.env.HEAL_KAYIT}-` : ''}sayfa-kayitlari.jsonl`);
const LINES_PER_SCREEN = 120;

if (typeof options.sor === 'string') await ask(options.sor);
else if (options.profil) await profile();
else {
  console.error('Kullanım: node tools/sayfa.mjs --profil [--ekran <no>] | --sor "<soru>" [--ekran <no>]');
  process.exit(2);
}

/** The different screens of the recording: one entry per distinct structure, the last state of each kept. */
function load() {
  if (!existsSync(rawFile)) {
    console.error('Sayfa kaydı yok. Önce: node tools/servis.mjs --kaydet --etiket @sayfa (ServiceCalls.java güncel olmalı: sayfa kaydını o yapar).');
    process.exit(1);
  }
  const screens = new Map();
  for (const line of readFileSync(rawFile, 'utf8').split(/\r?\n/).filter(Boolean)) {
    let entry;
    try { entry = JSON.parse(line); } catch { continue; }
    const elements = entry.page?.elements ?? [];
    if (elements.length === 0) continue;
    // Same screen = same address and the same set of test ids and controls, whatever the texts are.
    const signature = `${entry.page.url}|${elements.map(element => `${element.t}:${idBase(element.id ?? '')}`).join(',')}`;
    const known = screens.get(signature);
    screens.set(signature, { scenario: entry.scenario, steps: [...(known?.steps ?? []), entry.step], url: entry.page.url, title: entry.page.title, cut: entry.page.cut, elements });
  }
  const list = [...screens.values()];
  if (options.ekran !== undefined) {
    const one = list[Number(options.ekran) - 1];
    if (!one) {
      console.error(`Ekran ${options.ekran} yok; kayıtta ${list.length} ekran var.`);
      process.exit(1);
    }
    return [{ ...one, number: Number(options.ekran) }];
  }
  return list.map((screen, index) => ({ ...screen, number: index + 1 }));
}

/** "accounts-item-17" and "accounts-item-18" are the same kind of element. */
function idBase(id) {
  return id.replace(/[-_]\d+$/, '');
}

/** Name under which an element's value is judged: its test id, else its label or placeholder. */
function keyOf(element) {
  return `ekran.${idBase(element.id ?? '') || element.l || element.p || element.t}`;
}

/**
 * Is the value of this element personal? A test id is several words ("profile-fullname-input"), so each
 * word and each pair of neighbours is judged as a field name; an id that names a code or a state is not split.
 */
function hiddenElement(element) {
  const values = [element.v, element.x].filter(Boolean);
  if (values.length === 0) return false;
  if (isHidden(keyOf(element), values)) return true;
  const words = idBase(element.id ?? '').split(/[-_.]/).filter(Boolean);
  if (words.some(word => /^(type|tip|tipi|kod|kodu|code|status|durum|flag|currency|segment|count|adet)$/i.test(word))) return false;
  const names = [...words, ...words.slice(1).map((word, index) => words[index] + word)];
  return names.some(name => isHidden(`ekran.${name}`, values));
}

function scan(screens) {
  const fields = new Map();
  for (const screen of screens) {
    for (const element of screen.elements) {
      if (!element.id) continue;
      for (const value of [element.v, element.x]) if (value) fields.set(keyOf(element), [...(fields.get(keyOf(element)) ?? []), value]);
    }
  }
  return learnPersonal([...fields.entries()].map(([name, values]) => ({ path: name, values })));
}

/** One element as a line; `mask` false gives the line the local model reads. */
function lineOf(element, mask) {
  const hidden = mask && hiddenElement(element);
  const show = text => (hidden ? '«gizli»' : mask ? cutPersonal(text).text : text);
  const parts = [`${'  '.repeat(Math.min(element.d, 12))}${element.t}${element.ty && element.ty !== 'text' ? `[${element.ty}]` : ''}`];
  if (element.id) parts.push(`[${element.id}]`);
  if (element.r) parts.push(`rol:${element.r}`);
  if (element.l) parts.push(`etiket:"${element.l}"`);
  if (element.x) parts.push(`"${show(element.x)}"`);
  if (element.v !== undefined) parts.push(`değer:"${show(element.v)}"`);
  if (element.p) parts.push(`ipucu:"${element.p}"`);
  if (element.c !== undefined) parts.push(element.c ? 'işaretli' : 'işaretsiz');
  if (element.n !== undefined) parts.push(`${element.n} seçenek`);
  if (element.off) parts.push('(kapalı)');
  return parts.join(' ');
}

function heading(screen) {
  return `EKRAN ${screen.number}: ${screen.url || '/'}${screen.title ? `  "${screen.title}"` : ''}  (senaryo: ${screen.scenario}; adım ${screen.steps.join(', ')}; ${screen.elements.length} öğe${screen.cut ? ', sayfa büyük olduğu için kesildi' : ''})`;
}

async function profile() {
  const screens = load();
  const scanned = await scan(screens);
  console.log(`SAYFA PROFİLİ (${screens.length} ekran; test-id'ler köşeli parantezde, kişisel veri gizlidir)`);
  const full = options.ekran !== undefined;
  for (const screen of screens) {
    console.log(`\n${heading(screen)}`);
    const lines = screen.elements.map(element => lineOf(element, true));
    for (const line of full ? lines : lines.slice(0, LINES_PER_SCREEN)) console.log(`  ${line}`);
    if (!full && lines.length > LINES_PER_SCREEN) console.log(`  ... ${lines.length - LINES_PER_SCREEN} öğe daha; tamamı için: --ekran ${screen.number}`);
  }
  const note = learnedNote(scanned);
  if (note) console.log(`\n${note}`);
  console.log('\nBir ekranın bir durumda nasıl göründüğünü sormak için: --sor "<soru>" (yerel model okur).');
  journal({ tool: 'sayfa', action: 'profil', screens: screens.length, elements: screens.reduce((sum, screen) => sum + screen.elements.length, 0) });
}

async function ask(question) {
  if (settings.service.askLocalLlm !== true) {
    console.error('Yerel modele soru sormak kapalı. Açmak için panelde "Veriyi yerel LLM yorumlasın" alanına evet yazın (heal.config.json: service.askLocalLlm).');
    process.exit(2);
  }
  if (!llmConfigured()) {
    console.error('Yerel LLM adresi tanımlı değil (panel: Yerel LLM adresi).');
    process.exit(2);
  }
  const screens = load();
  await scan(screens);
  const budget = Number(settings.service.llmChars) || 12000;
  const parts = [];
  let used = 0;
  for (const screen of screens) {
    const text = `### ${heading(screen)}\n${screen.elements.map(element => lineOf(element, false)).join('\n')}`;
    const room = budget - used;
    if (room < 400) break;
    parts.push(text.length > room ? `${text.slice(0, room)}\n...(kesildi)` : text);
    used += Math.min(text.length, room);
  }
  const messages = [
    {
      role: 'system',
      content: 'Bir test mühendisine yardım ediyorsun. Sana bir test koşusu sırasında ekranın aldığı hâller verilecek: her satır bir öğe, girinti iç içeliği gösterir, köşeli parantez içindeki öğenin test-id değeridir. '
        + 'Soruyu yalnızca bu veriye dayanarak, Türkçe ve kısa cevapla. Öğelere test-id değerleriyle değin; hangi ekranda olduğunu söyle. '
        + 'Amaç ekranın davranışını anlamak: hangi durumda hangi öğe görünüyor, kapalı ya da açık, hangi metin ya da değer çıkıyor. '
        + 'Tip, kod, durum, tutar ve müşteri no gibi iç numaraları geldiği gibi yaz. Kişi adı, telefon, e-posta, IBAN, adres, kimlik no, kart no ve doğum tarihi gibi değerleri ASLA yazma. '
        + 'Veride olmayan bir şeyi tahmin etme; emin değilsen "kayıtta görünmüyor" de.'
    },
    { role: 'user', content: `Soru: ${question}\n\n${parts.join('\n\n')}` }
  ];
  const answer = await chat(messages, { title: 'sayfa yorumu', timeoutMs: 180000, logRequest: `soru: ${question}\n(sayfa icerigi kayda yazilmadi; ${parts.length} ekran, ${used} karakter)`, logResponse: false });
  if (!answer.ok) {
    console.error(`Yerel model cevap vermedi: ${answer.hint ?? `HTTP ${answer.status}`}`);
    journal({ tool: 'sayfa', action: 'sor', status: 'failed' });
    process.exit(1);
  }
  const bag = { secrets: new Set(), visible: new Set() };
  for (const screen of screens) {
    for (const element of screen.elements) {
      const values = [element.v, element.x].filter(Boolean);
      const hidden = hiddenElement(element);
      for (const value of values) noteValue(bag, value, hidden);
    }
  }
  const filtered = filterAnswer(answer.content, sealed(bag));
  console.log(`YEREL MODELİN YORUMU (${parts.length} ekran okundu${parts.length < screens.length ? '; kalanı bütçeye sığmadı, --ekran ile tek ekran sorun' : ''}${filtered.cut ? `; ${filtered.cut} gizli değer cevaptan çıkarıldı` : ''})`);
  console.log(filtered.text);
  console.log('\nNot: bu bir modelin yorumudur. Doğrulama yazmadan önce ilgili öğeyi sayfa profilinde ya da kodda kontrol edin.');
  journal({ tool: 'sayfa', action: 'sor', status: 'ok', screens: parts.length, chars: used, cut: filtered.cut, ms: answer.ms });
}
