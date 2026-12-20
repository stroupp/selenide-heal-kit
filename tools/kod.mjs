#!/usr/bin/env node
// BFF and BE code without downloading it by hand. With a repository address in heal.env
// (HEAL_BFF_REPO, HEAL_BE_REPO; "address" or "address#branch") the kit keeps its own copy, one
// commit deep, outside the test project and outside the editor's workspace, and refreshes it itself.
//
//   node tools/kod.mjs --durum                         where each layer's code comes from and how old the copy is
//   node tools/kod.mjs --guncelle [--katman bff|be]    fetch the newest state now
//   node tools/kod.mjs --oku --katman bff --dosya <path> [--satir 40-120]
//       Lines of one file with line numbers (the copy is outside the workspace, so the assistant reads it this way).
//   node tools/kod.mjs --ara "<text>" --katman bff     where a text occurs (file:line), plain text, at most 60 hits
//
// Read only: nothing is committed or pushed, and the copy is replaced by the remote state on every fetch.
// Sign-in is the git sign-in the user already has; the kit never asks for or stores a password.

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { journal, layerRepo, layerRoot, loadEnv, parseArgs, startRun, syncLayer } from './lib.mjs';

loadEnv();
startRun('kod');
const { options } = parseArgs();
const LAYERS = ['bff', 'be'];
const SKIP = new Set(['node_modules', 'target', 'build', 'dist', '.git', '.idea', 'coverage']);

if (options.guncelle) update();
else if (options.oku) read();
else if (typeof options.ara === 'string') search();
else status();

function wantedLayer() {
  const name = String(options.katman ?? '').toLowerCase();
  if (!LAYERS.includes(name)) {
    console.error('Hangi katman? --katman bff ya da --katman be');
    process.exit(2);
  }
  const layer = layerRoot(name);
  if (!layer.root || !existsSync(layer.root)) {
    console.error(`${name.toUpperCase()} kodu yok: ${layer.note ?? 'panelde klasör ya da depo adresi verilmedi'}.`);
    process.exit(1);
  }
  return { name, root: path.resolve(layer.root) };
}

function status() {
  console.log('KATMAN KODU');
  for (const name of LAYERS) {
    const repo = layerRepo(name);
    const folder = (process.env[name === 'bff' ? 'HEAL_BFF_ROOT' : 'HEAL_BE_ROOT'] ?? '').trim();
    if (folder) {
      console.log(`  ${name.toUpperCase().padEnd(4)} klasörden: ${existsSync(folder) ? 'var' : 'klasör bulunamadı'}${repo ? ' (depo adresi de yazılı; klasör öncelikli)' : ''}`);
    } else if (repo) {
      const stamp = [path.join(repo.dir, '.git', 'FETCH_HEAD'), path.join(repo.dir, '.git', 'HEAD')].find(existsSync);
      const age = stamp ? Math.round((Date.now() - statSync(stamp).mtimeMs) / 3600000) : undefined;
      console.log(`  ${name.toUpperCase().padEnd(4)} depodan${repo.branch ? ` (dal: ${repo.branch})` : ''}: ${stamp ? `kopya var, ${age} saat önce alındı` : 'henüz alınmadı (ilk kullanımda alınır)'}`);
    } else {
      console.log(`  ${name.toUpperCase().padEnd(4)} verilmedi (panel: klasör ya da depo adresi)`);
    }
  }
  console.log('\nKopya 12 saatten eskiyse araçlar kendisi yeniler. Hemen yenilemek için: node tools/kod.mjs --guncelle');
}

function update() {
  const names = options.katman ? [String(options.katman).toLowerCase()] : LAYERS.filter(name => layerRepo(name));
  if (names.length === 0 || !names.every(name => LAYERS.includes(name) && layerRepo(name))) {
    console.error('Depo adresi tanımlı değil. Panelde "BFF deposunun adresi" / "BE deposunun adresi" alanını doldurun (ör. https://sunucu/scm/proje/depo.git#develop).');
    process.exit(2);
  }
  let failed = 0;
  for (const name of names) {
    const result = syncLayer(name);
    if (!result.ok) failed++;
    console.log(`  ${name.toUpperCase().padEnd(4)} ${result.ok ? `TAMAM: ${result.message}` : `HATA: ${result.message}`}`);
  }
  journal({ tool: 'kod', action: 'guncelle', layers: names.length, failed });
  if (failed) process.exit(1);
}

function read() {
  const layer = wantedLayer();
  const file = path.resolve(layer.root, String(options.dosya ?? ''));
  // Only files inside the layer's folder.
  if (typeof options.dosya !== 'string' || !(file === layer.root || file.startsWith(layer.root + path.sep)) || file.includes(`${path.sep}.git${path.sep}`) || !existsSync(file) || !statSync(file).isFile()) {
    console.error('Dosya bulunamadı. --dosya katmanın köküne göre yol olmalı (uç haritasının ve taslak kuralların gösterdiği yol).');
    process.exit(1);
  }
  const lines = readFileSync(file, 'utf8').split(/\r?\n/);
  const range = /^(\d+)(?:-(\d+))?$/.exec(String(options.satir ?? ''));
  const start = range ? Math.max(1, Number(range[1])) : 1;
  const end = Math.min(lines.length, range ? Number(range[2] ?? Number(range[1]) + 60) : start + 399, start + 399);
  console.log(`${layer.name.toUpperCase()}:${path.relative(layer.root, file).replaceAll('\\', '/')} (satır ${start}-${end} / ${lines.length})`);
  for (let index = start; index <= end; index++) console.log(`${index}| ${lines[index - 1]}`);
  if (end < lines.length) console.log(`... devamı için: --satir ${end + 1}-${Math.min(lines.length, end + 400)}`);
  journal({ tool: 'kod', action: 'oku', layer: layer.name, lines: end - start + 1 });
}

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    if (SKIP.has(entry.name)) return [];
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : /\.(java|kt|ts|tsx|js|jsx|xml|ya?ml|properties|sql|json)$/.test(entry.name) ? [full] : [];
  });
}

function search() {
  const layer = wantedLayer();
  const needle = options.ara.toLowerCase();
  if (needle.length < 3) {
    console.error('Aranacak metin en az 3 karakter olmalı.');
    process.exit(2);
  }
  const hits = [];
  for (const file of walk(layer.root)) {
    if (statSync(file).size > 1024 * 1024) continue;
    const lines = readFileSync(file, 'utf8').split(/\r?\n/);
    lines.forEach((text, index) => {
      if (hits.length < 61 && text.toLowerCase().includes(needle)) hits.push(`${path.relative(layer.root, file).replaceAll('\\', '/')}:${index + 1}  ${text.trim().slice(0, 160)}`);
    });
    if (hits.length > 60) break;
  }
  console.log(`${layer.name.toUpperCase()} içinde "${options.ara}": ${hits.length > 60 ? '60+ yer (ilk 60)' : `${hits.length} yer`}`);
  for (const hit of hits.slice(0, 60)) console.log(`  ${hit}`);
  journal({ tool: 'kod', action: 'ara', layer: layer.name, hits: Math.min(hits.length, 60) });
}
