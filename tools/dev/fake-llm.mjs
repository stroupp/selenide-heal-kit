#!/usr/bin/env node
// Stand-in for the bank's local LLM, only for trying the healer's LLM path on this machine.
// It speaks the OpenAI chat completions format, saves the last request to target/heal-llm-request.json
// and answers with a crude rule: pick the element in the snippet whose own line or parent line
// mentions a word of the missing test id. A real model replaces this by setting HEAL_LLM_ENDPOINT.
//
//   node tools/dev/fake-llm.mjs        (listens on http://127.0.0.1:8765/v1/chat/completions)

import { writeFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { ensureDir, testsRoot } from '../lib.mjs';

const GENERIC = ['input', 'button', 'select', 'checkbox', 'field', 'page', 'panel', 'message'];

http.createServer((request, response) => {
  let raw = '';
  request.on('data', chunk => { raw += chunk; });
  request.on('end', () => {
    response.setHeader('Content-Type', 'application/json');
    if (request.url.endsWith('/models')) {
      response.end(JSON.stringify({ data: [{ id: 'fake-heal-model' }] }));
      return;
    }
    let body;
    try { body = JSON.parse(raw); } catch { response.writeHead(400); response.end('{"error":"bad json"}'); return; }
    if (!/Missing test id: /.test(body.messages.at(-1).content)) {
      response.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' }] }));
      return;
    }
    ensureDir(path.join(testsRoot, 'target'));
    writeFileSync(path.join(testsRoot, 'target', 'heal-llm-request.json'), JSON.stringify(body, null, 2), 'utf8');

    const user = body.messages.at(-1).content;
    const missing = /Missing test id: (\S+)/.exec(user)[1];
    const candidates = [...user.matchAll(/"testId": "([^"]+)"/g)].map(match => match[1]);
    const page = missing.split('-')[0];
    const words = missing.split('-').filter(word => word !== page && !GENERIC.includes(word));
    const outline = user.slice(user.indexOf('Page snippet')).split('\n');

    let answer = { testId: null, ref: null, reason: 'nothing in the snippet mentions the missing element' };
    for (let i = 1; i < outline.length; i++) {
      const context = `${outline[i - 1]} ${outline[i]}`.toLowerCase();
      const word = words.find(candidate => context.includes(candidate));
      if (!word) continue;
      const testId = /data-test-id="([^"]+)"/.exec(outline[i])?.[1];
      const ref = / ref="(e\d+)"/.exec(outline[i])?.[1];
      if (testId && candidates.includes(testId)) {
        answer = { testId, ref: null, reason: `the element labelled "${word}" now carries ${testId}` };
        break;
      }
      if (ref) {
        answer = { testId: null, ref, reason: `the element labelled "${word}" is on the page without a test id` };
        break;
      }
    }

    response.writeHead(200, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: JSON.stringify(answer) } }] }));
  });
}).listen(8765, '127.0.0.1', () => console.log('fake LLM on http://127.0.0.1:8765/v1/chat/completions'));
