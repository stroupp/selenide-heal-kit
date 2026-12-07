#!/usr/bin/env node
// Test id audit for one React page.
//
//   node tools/audit-testids.mjs --ui <ui project root> --entry <page file> [--page <name>]
//   node tools/audit-testids.mjs --apply [--plan <plan.json>]
//
// Audit: scans the page file and the local components it imports, lists every element a test would
// touch, which ones already have data-test-id and which do not, and proposes ids as <page>-<what>-<kind>.
// The result is written to target/flow/testid-plan.json. Edit "proposed" (and "apply") there, then
// run --apply to insert the approved ids into the React source. Nothing is changed without --apply.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { config, ensureDir, flowDir, journal, loadEnv, parseArgs, recordObstacle, startRun } from './lib.mjs';

loadEnv();
startRun('audit');
const settings = config();
const TEST_ID = settings.testIdAttribute;
const EXTRA_KINDS = Object.entries(settings.extraComponentKinds).map(([kind, pattern]) => [kind, new RegExp(pattern, 'i')]);
const ASSERTABLE = new RegExp(settings.assertableClassPattern, 'i');
const { options } = parseArgs();
const planFile = path.resolve(options.plan ?? path.join(flowDir, 'testid-plan.json'));

if (options.apply) {
  applyPlan();
} else {
  audit();
}

function audit() {
  if (!options.entry) {
    console.error('Kullanım: node tools/audit-testids.mjs --ui <ui kökü> --entry <sayfa dosyası> [--page <ad>]');
    process.exit(2);
  }
  const uiRoot = path.resolve(options.ui ?? process.env.HEAL_UI_ROOT ?? process.cwd());
  const entry = path.resolve(uiRoot, options.entry);
  if (!existsSync(entry)) {
    recordObstacle({ step: 1, kind: 'sayfa-dosyasi-yok', command: 'audit-testids', detail: `Entry file not found: ${entry}` });
    process.exit(1);
  }

  const page = slugTokens(options.page ?? defaultPageName(entry)).join('-');
  const files = collectFiles(entry);
  const items = files.flatMap(file => scanFile(file, file === entry, page, uiRoot));
  dedupeProposals(items);

  const count = status => items.filter(item => item.status === status).length;
  const missing = items.filter(item => ['missing', 'component', 'inside-component'].includes(item.status)).length;
  const summary = {
    total: items.length,
    ok: count('ok'),
    dynamic: count('dynamic'),
    nonconforming: count('nonconforming'),
    missing
  };
  const mode = missing > 0 ? 'tam' : 'id-hazir';
  const plan = { page, uiRoot, entry: rel(uiRoot, entry), files: files.map(file => rel(uiRoot, file)), mode, summary, items };

  ensureDir(path.dirname(planFile));
  writeFileSync(planFile, `${JSON.stringify(plan, null, 2)}\n`, 'utf8');

  console.log(`Sayfa: ${page} | taranan dosya: ${files.length} | eleman: ${summary.total}`);
  console.log(`Test-id var: ${summary.ok + summary.dynamic} | kurala uymayan: ${summary.nonconforming} | eksik: ${summary.missing}`);
  console.log('');
  console.log('| Dosya:satır | Eleman | Durum | Mevcut / önerilen id | Not |');
  console.log('|---|---|---|---|---|');
  for (const item of items) {
    const id = item.existing ?? item.proposed;
    console.log(`| ${item.file}:${item.line} | <${item.tag}> ${item.kind} | ${item.status} | \`${id}\` | ${item.note ?? ''} |`);
  }
  console.log('');
  console.log(`Önerilen mod: ${mode}${mode === 'id-hazir' ? ' (test-id adımlarını atla, doğrudan test üret)' : ' (önerilen id\'leri gözden geçir, onaylat, sonra --apply)'}`);
  console.log(`Plan: ${path.relative(process.cwd(), planFile)}`);
  journal({ tool: 'audit', page, files: files.length, ...summary, unnamed: items.filter(item => /ad çıkarılamadı/.test(item.note ?? '')).length, mode });
}

function applyPlan() {
  const plan = JSON.parse(readFileSync(planFile, 'utf8'));
  const byFile = new Map();
  for (const item of plan.items) {
    if (item.apply && !item.applied && !item.existing) {
      byFile.set(item.file, [...(byFile.get(item.file) ?? []), item]);
    }
  }

  let inserted = 0;
  for (const [file, items] of byFile) {
    const absolute = path.resolve(plan.uiRoot, file);
    let source = readFileSync(absolute, 'utf8');
    // Insert from the end of the file backwards so earlier offsets stay valid.
    for (const item of items.sort((a, b) => b.insertAt - a.insertAt)) {
      const opening = `<${item.tag}`;
      if (source.slice(item.insertAt - opening.length, item.insertAt) !== opening) {
        recordObstacle({ step: 3, kind: 'plan-eskimis', command: 'audit-testids --apply', detail: `${file}:${item.line} no longer matches the plan. Run the audit again.` });
        process.exit(1);
      }
      const attribute = item.proposedExpr ? ` ${TEST_ID}={${item.proposedExpr}}` : ` ${TEST_ID}="${item.proposed}"`;
      source = source.slice(0, item.insertAt) + attribute + source.slice(item.insertAt);
      item.applied = true;
      inserted++;
      console.log(`+ ${file}:${item.line} <${item.tag}> ${attribute.trim()}`);
    }
    writeFileSync(absolute, source, 'utf8');
  }

  writeFileSync(planFile, `${JSON.stringify(plan, null, 2)}\n`, 'utf8');
  const skipped = plan.items.filter(item => !item.existing && !item.applied);
  journal({ tool: 'apply', page: plan.page, inserted, skipped: skipped.length });
  console.log(`\n${inserted} test-id eklendi.`);
  if (skipped.length > 0) {
    console.log(`${skipped.length} eleman eklenmedi (apply: false): ${skipped.map(item => `${item.file}:${item.line}`).join(', ')}`);
  }
}

// ---------- scanning ----------

function collectFiles(entry) {
  const seen = [entry];
  for (let i = 0; i < seen.length && seen.length < 60; i++) {
    const source = readFileSync(seen[i], 'utf8');
    for (const match of source.matchAll(/import\s+(?:[^'"]*?\s+from\s+)?['"](\.{1,2}\/[^'"]+)['"]/g)) {
      const resolved = resolveImport(path.dirname(seen[i]), match[1]);
      if (resolved && !seen.includes(resolved) && hasJsx(resolved)) {
        seen.push(resolved);
      }
    }
  }
  return seen;
}

function resolveImport(dir, specifier) {
  const base = path.resolve(dir, specifier);
  const tries = [base, ...['.tsx', '.jsx', '.ts', '.js'].map(ext => base + ext), ...['.tsx', '.jsx', '.ts', '.js'].map(ext => path.join(base, `index${ext}`))];
  return tries.find(file => existsSync(file) && /\.(tsx|jsx|ts|js)$/.test(file));
}

function hasJsx(file) {
  return /<[A-Za-z][\w.-]*[\s/>]/.test(readFileSync(file, 'utf8')) && /\breturn\b/.test(readFileSync(file, 'utf8'));
}

function scanFile(file, isEntry, page, uiRoot) {
  const source = readFileSync(file, 'utf8');
  const items = [];
  const rootIndex = isEntry ? firstReturnedTag(source) : -1;

  for (const match of source.matchAll(/<([A-Za-z][\w.-]*)(?=[\s/>])/g)) {
    if (/[\w)\]]/.test(source[match.index - 1] ?? '')) continue; // generics, comparisons
    const tag = parseTag(source, match.index);
    if (!tag) continue;

    const existing = tag.attrs[TEST_ID];
    const isRoot = match.index === rootIndex;
    const kind = isRoot ? 'page' : kindOf(tag);
    if (!existing && !kind) continue;

    const item = {
      file: rel(uiRoot, file),
      line: source.slice(0, match.index).split('\n').length,
      tag: tag.name,
      kind: kind ?? 'element',
      insertAt: tag.nameEnd
    };

    if (existing) {
      if (typeof existing.literal === 'string') {
        item.existing = existing.literal;
        item.status = /^[a-z0-9]+(-[a-z0-9]+)+$/.test(existing.literal) ? 'ok' : 'nonconforming';
        if (item.status === 'nonconforming') item.note = 'kebab-case değil';
      } else {
        item.existing = `{${existing.expr}}`;
        item.status = 'dynamic';
        item.note = 'çalışma zamanında üretiliyor';
      }
      items.push(item);
      continue;
    }

    const isComponent = /^[A-Z]/.test(tag.name);
    const hint = isRoot ? [] : slugTokens(hintFor(source, match.index, tag)).filter(token => token !== page && token !== item.kind);
    item.proposed = [page, ...hint.slice(0, 3), item.kind].filter(Boolean).join('-');
    if (hint.length === 0 && !isRoot) {
      item.note = 'ad çıkarılamadı, elle adlandır';
    }

    if (tag.attrs.key?.expr) {
      item.proposedExpr = `\`${page}-item-\${${tag.attrs.key.expr}}\``;
      item.proposed = `${page}-item-<${tag.attrs.key.expr}>`;
      item.note = 'liste elemanı, id anahtardan üretilir';
    }

    if (isComponent) {
      item.status = 'component';
      item.apply = true;
      item.note = [item.note, 'bileşen bu prop\'u DOM\'a aktarmalı; adım 4 doğrular'].filter(Boolean).join('; ');
    } else if (!isEntry) {
      item.status = 'inside-component';
      item.apply = false;
      item.note = [item.note, 'ortak bileşenin içi: sabit id tekrar eder, id kullanım yerinden gelmeli'].filter(Boolean).join('; ');
    } else {
      item.status = 'missing';
      item.apply = true;
    }
    items.push(item);
  }
  return items;
}

function firstReturnedTag(source) {
  const match = /\breturn\s*\(?\s*</.exec(source);
  return match ? match.index + match[0].length - 1 : -1;
}

/** Parses a JSX opening tag starting at "<". Returns undefined when the text is not JSX. */
function parseTag(source, start) {
  const name = /^<([A-Za-z][\w.-]*)/.exec(source.slice(start, start + 120))[1];
  const nameEnd = start + 1 + name.length;
  const attrs = {};
  let i = nameEnd;

  while (i < source.length) {
    while (/\s/.test(source[i])) i++;
    if (source[i] === '>') return { name, nameEnd, end: i + 1, selfClosing: false, attrs };
    if (source.startsWith('/>', i)) return { name, nameEnd, end: i + 2, selfClosing: true, attrs };
    if (source[i] === '{') {
      const close = matchBrace(source, i);
      if (close < 0) return undefined;
      i = close + 1;
      continue;
    }
    const attribute = /^[A-Za-z_][\w:.-]*/.exec(source.slice(i, i + 120));
    if (!attribute) return undefined;
    i += attribute[0].length;
    while (/\s/.test(source[i])) i++;
    if (source[i] !== '=') {
      attrs[attribute[0]] = { literal: true };
      continue;
    }
    i++;
    while (/\s/.test(source[i])) i++;
    if (source[i] === '"' || source[i] === "'") {
      const close = source.indexOf(source[i], i + 1);
      if (close < 0) return undefined;
      attrs[attribute[0]] = { literal: source.slice(i + 1, close) };
      i = close + 1;
    } else if (source[i] === '{') {
      const close = matchBrace(source, i);
      if (close < 0) return undefined;
      attrs[attribute[0]] = { expr: source.slice(i + 1, close).trim() };
      i = close + 1;
    } else {
      return undefined;
    }
  }
  return undefined;
}

function matchBrace(source, open) {
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    const char = source[i];
    if (char === '"' || char === "'" || char === '`') {
      i = skipString(source, i);
    } else if (char === '{') {
      depth++;
    } else if (char === '}' && --depth === 0) {
      return i;
    }
  }
  return -1;
}

function skipString(source, open) {
  for (let i = open + 1; i < source.length; i++) {
    if (source[i] === '\\') i++;
    else if (source[i] === source[open]) return i;
  }
  return source.length;
}

function kindOf(tag) {
  const { name, attrs } = tag;
  const type = typeof attrs.type?.literal === 'string' ? attrs.type.literal : '';
  const handler = Object.keys(attrs).find(attribute => /^on[A-Z]/.test(attribute));

  if (name === 'input') return type === 'checkbox' ? 'checkbox' : type === 'radio' ? 'radio' : /submit|button/.test(type) ? 'button' : 'input';
  if (name === 'textarea') return 'input';
  if (name === 'select') return 'select';
  if (name === 'button') return 'button';
  if (name === 'a') return 'link';

  if (/[A-Z]/.test(name[0]) || name.includes('-')) {
    const extra = EXTRA_KINDS.find(([, pattern]) => pattern.test(name));
    if (extra) return extra[0];
    if (/button|btn/i.test(name)) return 'button';
    if (/checkbox|switch|toggle/i.test(name)) return 'checkbox';
    if (/radio/i.test(name)) return 'radio';
    if (/select|dropdown|combo/i.test(name)) return 'select';
    if (/input|field|textbox|textarea/i.test(name)) return 'input';
    if (/link/i.test(name)) return 'link';
    if (attrs.onClick) return 'button';
    if (attrs.onChange) return 'input';
    return undefined;
  }

  // Elements a test asserts on: messages and result panels.
  const className = typeof attrs.className?.literal === 'string' ? attrs.className.literal : '';
  const role = typeof attrs.role?.literal === 'string' ? attrs.role.literal : '';
  if (/^(alert|status)$/.test(role) || ASSERTABLE.test(className)) {
    return ['section', 'div', 'article', 'aside'].includes(name) ? 'panel' : 'message';
  }
  if (attrs.key?.expr) return 'item';
  return handler && name !== 'form' ? 'button' : undefined;
}

function hintFor(source, start, tag) {
  const literal = attribute => (typeof tag.attrs[attribute]?.literal === 'string' ? tag.attrs[attribute].literal : undefined);
  const identifier = attribute => {
    const expr = tag.attrs[attribute]?.expr;
    return expr && /^[A-Za-z_]\w*$/.test(expr) ? expr.replace(/^(handle|on|set)(?=[A-Z])/, '') : undefined;
  };
  const placeholder = literal('placeholder');
  const className = literal('className');

  return [
    literal('aria-label'),
    literal('name'),
    literal('label'),
    literal('title'),
    labelText(source, start, tag),
    tag.selfClosing ? undefined : innerText(source, tag),
    identifier('onClick') ?? identifier('onSubmit'),
    placeholder && !/^[\d\s.,]+$/.test(placeholder) ? placeholder : undefined,
    literal('id'),
    identifier('value') ?? identifier('checked'),
    className
  ].find(value => value && slugTokens(value).length > 0) ?? '';
}

function labelText(source, start, tag) {
  const before = source.slice(Math.max(0, start - 400), start);
  const open = before.lastIndexOf('<label');
  if (open < 0 || before.indexOf('</label>', open) >= 0) return undefined;
  const leading = plainText(before.slice(before.indexOf('>', open) + 1));
  if (leading) return leading;
  const after = source.slice(tag.end, tag.end + 400);
  const close = after.indexOf('</label>');
  return close >= 0 ? plainText(after.slice(0, close)) : undefined;
}

function innerText(source, tag) {
  const close = source.indexOf(`</${tag.name}>`, tag.end);
  return close >= 0 && close - tag.end < 300 ? plainText(source.slice(tag.end, close)) : undefined;
}

function plainText(jsx) {
  return jsx.replace(/<[^>]*>/g, ' ').replace(/\{[^{}]*\}/g, ' ').replace(/\s+/g, ' ').trim();
}

function slugTokens(value) {
  const turkish = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u', Ç: 'c', Ğ: 'g', İ: 'i', Ö: 'o', Ş: 's', Ü: 'u' };
  return String(value)
    .replace(/[çğıöşüÇĞİÖŞÜ]/g, char => turkish[char])
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

function dedupeProposals(items) {
  const used = new Map();
  for (const item of items) {
    const id = item.existing ?? item.proposed;
    if (item.proposedExpr || !id) continue;
    const seen = used.get(id) ?? 0;
    used.set(id, seen + 1);
    if (seen > 0) {
      if (item.existing) {
        item.note = [item.note, 'aynı id birden fazla yerde'].filter(Boolean).join('; ');
      } else {
        item.proposed = `${id}-${seen + 1}`;
      }
    }
  }
}

function defaultPageName(entry) {
  const base = path.basename(entry).replace(/\.\w+$/, '');
  return (/^index$/i.test(base) ? path.basename(path.dirname(entry)) : base).replace(/(Page|Screen|App)$/, '');
}

function rel(root, file) {
  return path.relative(root, file).replaceAll('\\', '/');
}
