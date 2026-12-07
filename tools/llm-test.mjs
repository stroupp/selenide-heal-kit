#!/usr/bin/env node
// Tries the local LLM with the same kind of request the healer sends, on made-up data.
//
//   node tools/llm-test.mjs
//
// Checks: the server answers, which models it has, and whether the model picks the right element in
// three small cases (a renamed id, an element without an id, and a case with no right answer).
// It also reports how the model wraps its answer (thinking block, code fence, extra text) and how
// long it takes. Nothing from the project is sent; the page in the test is invented.

import { journal, loadEnv, startRun } from './lib.mjs';
import { chat, healMessages, listModels, llmConfigured, parseAnswer } from './llm.mjs';

loadEnv();
startRun('llm-test');

if (!llmConfigured()) {
  console.log('[HATA] HEAL_LLM_ENDPOINT bos. Adresi ayarla.cmd ile ya da eklenti panelinden girin.');
  journal({ tool: 'llm-test', status: 'ayar-yok' });
  process.exit(1);
}

const model = process.env.HEAL_LLM_MODEL ?? '(varsayilan)';
console.log(`LLM TESTI  model: ${model}  anahtar: ${process.env.HEAL_LLM_API_KEY ? 'var' : 'yok'}\n`);
const lines = [];
const mark = ok => (ok ? '[ OK ]' : '[HATA]');

// ---------- connection ----------
const { models, error: modelError, status: modelStatus } = await listModels();
if (models.length > 0) {
  const known = !process.env.HEAL_LLM_MODEL || models.includes(process.env.HEAL_LLM_MODEL);
  lines.push(`${mark(known)} model listesi: ${models.slice(0, 10).join(', ')}${known ? '' : `  -> "${model}" listede yok`}`);
} else {
  lines.push(`[UYARI] model listesi alinamadi (${modelError ?? `HTTP ${modelStatus}`}); zorunlu degil`);
}

const ping = await chat([{ role: 'user', content: 'Reply with the single word: ok' }], { maxTokens: 20, timeoutMs: 60000, title: 'ping' });
lines.push(`${mark(ping.ok)} baglanti: ${ping.ok ? `${ping.ms} ms` : ping.hint ?? `HTTP ${ping.status} ${ping.raw.slice(0, 100)}`}`);

// ---------- heal cases ----------
const CASES = [
  {
    name: 'A id degismis',
    missingId: 'transfer-amount-input',
    candidates: [
      { testId: 'transfer-sum-input', tag: 'input', type: 'text', label: 'Amount', shadowPath: ['mfe-transfer'] },
      { testId: 'transfer-iban-input', tag: 'input', type: 'text', label: 'IBAN', shadowPath: ['mfe-transfer'] },
      { testId: 'transfer-send-button', tag: 'button', text: 'Send', shadowPath: ['mfe-transfer'] }
    ],
    snippet: [
      '<form>',
      '  <label> IBAN',
      '    <input data-test-id="transfer-iban-input" type="text">',
      '  <label> Amount',
      '    <input data-test-id="transfer-sum-input" type="text">',
      '  <button data-test-id="transfer-send-button" type="submit"> Send'
    ].join('\n'),
    expect: answer => answer.testId === 'transfer-sum-input',
    expected: 'testId=transfer-sum-input'
  },
  {
    name: 'B id hic yok',
    missingId: 'transfer-note-input',
    candidates: [
      { testId: 'transfer-iban-input', tag: 'input', type: 'text', label: 'IBAN', shadowPath: ['mfe-transfer'] },
      { testId: 'transfer-send-button', tag: 'button', text: 'Send', shadowPath: ['mfe-transfer'] }
    ],
    snippet: [
      '<form>',
      '  <label> IBAN',
      '    <input data-test-id="transfer-iban-input" type="text">',
      '  <label> Note',
      '    <textarea ref="e1">',
      '  <button data-test-id="transfer-send-button" type="submit"> Send'
    ].join('\n'),
    expect: answer => answer.ref === 'e1' && !answer.testId,
    expected: 'ref=e1'
  },
  {
    name: 'C dogru cevap yok',
    missingId: 'transfer-otp-input',
    candidates: [
      { testId: 'transfer-iban-input', tag: 'input', type: 'text', label: 'IBAN', shadowPath: ['mfe-transfer'] },
      { testId: 'transfer-send-button', tag: 'button', text: 'Send', shadowPath: ['mfe-transfer'] }
    ],
    snippet: [
      '<form>',
      '  <label> IBAN',
      '    <input data-test-id="transfer-iban-input" type="text">',
      '  <button data-test-id="transfer-send-button" type="submit"> Send'
    ].join('\n'),
    expect: answer => !answer.testId && !answer.ref,
    expected: 'ikisi de null (uydurmamali)'
  }
];

let passed = 0;
const times = [];
const wrappings = new Set();
let reasoningField = false;
if (ping.ok) {
  for (const test of CASES) {
    const codeContext = `public void fill() {\n    byTestId("${test.missingId}").setValue("x");\n}`;
    const result = await chat(healMessages({ ...test, codeContext }), { title: `vaka ${test.name}` });
    if (!result.ok) {
      lines.push(`[HATA] ${test.name}: ${result.hint ?? `HTTP ${result.status}`}`);
      continue;
    }
    times.push(result.ms);
    reasoningField ||= result.hasReasoningField;
    const { json, wrapping, problem } = parseAnswer(result.content);
    wrapping.forEach(item => wrappings.add(item));
    const ok = Boolean(json) && test.expect(json);
    if (ok) passed++;
    const got = json ? `testId=${JSON.stringify(json.testId ?? null)} ref=${JSON.stringify(json.ref ?? null)}` : problem;
    lines.push(`${mark(ok)} ${test.name}: ${got}  (${result.ms} ms${result.finish && result.finish !== 'stop' ? `, bitis=${result.finish}` : ''})${ok ? '' : `  beklenen: ${test.expected}`}`);
  }
}

for (const line of lines) console.log(line);
const average = times.length ? Math.round(times.reduce((sum, ms) => sum + ms, 0) / times.length) : undefined;
console.log('');
if (ping.ok) {
  console.log(`Cevap sarmasi: ${[...wrappings].join(', ') || 'yok (duz JSON)'}${reasoningField ? ' | ayri dusunme alani var' : ''}`);
  console.log(`Ortalama sure: ${average ?? '-'} ms`);
  console.log(passed === CASES.length
    ? `Sonuc: ${passed}/${CASES.length}. Healer bu modelle kullanilabilir.`
    : `Sonuc: ${passed}/${CASES.length}. ${passed >= 2 ? 'Kismen kullanilabilir; healer gecersiz cevabi zaten reddeder.' : 'Bu model/ayar healer icin guvenilir degil; healer kuralla calismaya devam eder.'}`);
}
console.log('Tam istek ve cevaplar bu kosunun kaydinda: node tools/rapor.mjs --log son');

journal({
  tool: 'llm-test',
  status: !ping.ok ? 'baglanamadi' : passed === CASES.length ? 'gecti' : 'kismi',
  model: process.env.HEAL_LLM_MODEL ? 'ayarli' : 'varsayilan',
  models: models.length,
  ping: ping.ok ? ping.ms : (ping.hint ?? `HTTP ${ping.status}`),
  cases: `${passed}/${CASES.length}`,
  avgMs: average,
  wrapping: [...wrappings],
  reasoningField
});
process.exitCode = ping.ok && passed === CASES.length ? 0 : 1;
