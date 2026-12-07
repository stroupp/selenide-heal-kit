// Shared helpers for the flow scripts. No dependencies.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** The test project is the folder that contains tools/. */
export const testsRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const flowDir = path.join(testsRoot, 'target', 'flow');
export const healDir = path.join(testsRoot, 'target', 'heal');
export const obstacleFile = path.join(testsRoot, 'engeller.md');

export const envFile = path.join(testsRoot, 'heal.env');

/**
 * Loads heal.env (machine settings and secrets) into process.env. A variable that is already set in
 * the environment wins. Child processes (the test run) inherit the values. Returns the keys it found.
 */
export function loadEnv() {
  if (!existsSync(envFile)) return [];
  const keys = [];
  for (const line of readFileSync(envFile, 'utf8').replace(/^﻿/, '').split(/\r?\n/)) {
    const match = /^\s*([A-Z_][A-Z0-9_]*)=(.*)$/.exec(line);
    if (!match || match[2].trim() === '') continue;
    keys.push(match[1]);
    if (process.env[match[1]] === undefined) {
      process.env[match[1]] = match[2].trim();
    }
  }
  return keys;
}

/** --name value pairs and bare --flags; everything after "--" is returned as rest. */
export function parseArgs(argv = process.argv.slice(2)) {
  const split = argv.indexOf('--');
  const own = split >= 0 ? argv.slice(0, split) : argv;
  const options = {};
  for (let i = 0; i < own.length; i++) {
    if (!own[i].startsWith('--')) continue;
    const next = own[i + 1];
    if (next === undefined || next.startsWith('--')) {
      options[own[i].slice(2)] = true;
    } else {
      options[own[i].slice(2)] = next;
      i++;
    }
  }
  return { options, rest: split >= 0 ? argv.slice(split + 1) : [] };
}

export function ensureDir(dir) {
  mkdirSync(dir, { recursive: true });
  return dir;
}

/**
 * Removes what must not leave the bank: hosts, IPs, file paths, e-mails, long numbers.
 * Best effort only. Read a record before sharing it.
 */
export function sanitize(text) {
  // The project's own location first (it may contain spaces, which the generic path rule cannot follow).
  const forward = testsRoot.replaceAll('\\', '/');
  const ownRoots = [testsRoot, forward, `/${forward}`, encodeURI(forward), `/${encodeURI(forward)}`]
    .sort((a, b) => b.length - a.length);
  let cleaned = String(text);
  for (const ownRoot of ownRoots) {
    cleaned = cleaned.replaceAll(ownRoot, '<proje>');
  }
  return cleaned
    .replace(/\bfile:\/+<proje>/gi, '<proje>')
    .replace(/\b[\w.+-]+@[\w-]+(\.[\w-]+)+\b/g, '<email>')
    .replace(/\b(https?|wss?):\/\/[^\s/"'<>)]+/gi, '$1://<host>')
    .replace(/\b\d{1,3}(\.\d{1,3}){3}(:\d+)?\b/g, '<ip>')
    .replace(/\bfile:\/+[^\s"'<>)]+/gi, '<path>')
    .replace(/\b[A-Za-z]:[\\/][^\s"'<>|)]+/g, '<path>')
    .replace(/(^|[\s"'(])\/(?:[\w.-]+\/){2,}[\w.-]+/g, '$1<path>')
    .replace(/\b\d{8,}\b/g, '<number>');
}

function versions() {
  const found = { node: process.version, os: `${os.platform()} ${os.release()}` };
  const pom = path.join(testsRoot, 'pom.xml');
  if (existsSync(pom)) {
    const xml = readFileSync(pom, 'utf8');
    for (const name of ['selenide', 'cucumber', 'testng']) {
      const match = new RegExp(`<${name}\\.version>([^<]+)<`).exec(xml);
      if (match) found[name] = match[1];
    }
    const release = /<maven\.compiler\.(?:release|source)>([^<]+)</.exec(xml);
    if (release) found.java = release[1];
  }
  return Object.entries(found).map(([name, value]) => `${name} ${value}`).join(', ');
}

/**
 * Appends one obstacle record to engeller.md. Called by the scripts on every failure they cannot
 * resolve, and by Copilot through tools/obstacle.mjs.
 */
export function recordObstacle({ step, kind, command, detail, tried }) {
  if (!existsSync(obstacleFile)) {
    appendFileSync(obstacleFile, [
      '# Engel kayıtları',
      '',
      'Akışta çözülemeyen her hata buraya aynı biçimde eklenir. Kayıtlar otomatik temizlenir',
      '(sunucu adı, IP, dosya yolu, e-posta, uzun sayılar), ama paylaşmadan önce okuyun.',
      ''
    ].join('\n'), 'utf8');
  }

  const cleanDetail = sanitize(detail ?? '').trim();
  const id = `E${String((readFileSync(obstacleFile, 'utf8').match(/^## /gm) ?? []).length + 1).padStart(2, '0')}`;
  journal({ tool: 'engel', id, step: String(step), kind, gist: gistOf(cleanDetail), tried: tried ? sanitize(tried).slice(0, 120) : undefined });

  const record = [
    '',
    `## ${id} | ${stamp()} | adım: ${step} | sınıf: ${kind}`,
    '',
    command ? `- Komut: \`${sanitize(command)}\`` : undefined,
    `- Sürümler: ${versions()}`,
    tried ? `- Denenen: ${sanitize(tried)}` : undefined,
    '',
    '```',
    cleanDetail.split(/\r?\n/).slice(0, 30).join('\n'),
    '```',
    ''
  ].filter(line => line !== undefined).join('\n');

  appendFileSync(obstacleFile, record, 'utf8');
  console.log(`Engel kaydı eklendi: engeller.md (${id}, adım ${step}, ${kind})`);
  return id;
}

/** Version of this kit. Shown in every report so it is clear which scripts produced it. */
export const KIT_VERSION = '0.2.0';
export const journalFile = path.join(testsRoot, 'heal-gunluk.jsonl');

/** Local time as "2026-12-07 14:31". */
export function stamp(date = new Date()) {
  const pad = number => String(number).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/**
 * Appends one line to heal-gunluk.jsonl. Every script records what it did and how it ended, so
 * tools/rapor.mjs can show what works and what does not on this machine. Values are sanitized.
 */
export function journal(event) {
  try {
    const clean = JSON.parse(sanitize(JSON.stringify(event)));
    appendFileSync(journalFile, `${JSON.stringify({ t: stamp(), ...clean })}\n`, 'utf8');
  } catch {
    // The journal must never break the tool that writes to it.
  }
}

/** The one or two lines of an error text that say what went wrong and where. */
export function gistOf(detail) {
  const lines = detail.split(/\r?\n/).map(line => line.replace(/^\[ERROR\]\s*/, '').trim()).filter(Boolean);
  const index = lines.findIndex(line => /cannot find symbol|Element (not found|should)|Undefined|Ambiguous|ERR_[A-Z_]+|Could not|Unable to|not recognized|Exception|Timeout/i.test(line));
  let cause = lines[Math.max(index, 0)] ?? '';
  if (cause.endsWith(':') && lines[index + 1]) cause += ` ${lines[index + 1]}`; // the message is on the next line
  const frame = /([A-Z]\w+\.(?:java|feature)):\[?(\d+)/.exec(detail);
  const symbol = lines.find(line => /^symbol:/.test(line));
  return [frame ? `${frame[1]}:${frame[2]}` : undefined, cause.replace(/<proje>\S*\s*/g, '').slice(0, 110), symbol]
    .filter(Boolean).join(' | ').slice(0, 170);
}
