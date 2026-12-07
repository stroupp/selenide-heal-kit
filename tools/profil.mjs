#!/usr/bin/env node
// Describes the shape of the test project and the UI project in numbers and names of well-known
// tools, without any code, class name, package name or text from the project.
//
//   node tools/profil.mjs
//
// The result goes to the journal and appears in the status report. With it, someone who cannot see
// the project can still tell how it is built: which runner, how locators are written, which test id
// attribute is in use, whether shadow roots are open, whether the browser is remote, and so on.

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { config, journal, loadEnv, startRun, testsRoot } from './lib.mjs';

loadEnv();
startRun('profil');
const settings = config();
const facts = {};
const ID_ATTRIBUTES = ['data-test-id', 'data-testid', 'data-test', 'data-qa', 'data-cy', 'data-automation-id'];

function walk(dir, keep, limit = 6000, out = []) {
  if (!existsSync(dir) || out.length >= limit) return out;
  for (const name of readdirSync(dir)) {
    if (['node_modules', 'target', 'build', 'dist', '.git', 'coverage'].includes(name)) continue;
    const entry = path.join(dir, name);
    let info;
    try { info = statSync(entry); } catch { continue; }
    if (info.isDirectory()) walk(entry, keep, limit, out);
    else if (keep(entry) && info.size < 1024 * 1024) out.push(entry);
    if (out.length >= limit) break;
  }
  return out;
}

const read = file => { try { return readFileSync(file, 'utf8'); } catch { return ''; } };
const count = (text, pattern) => (text.match(pattern) ?? []).length;

// ---------- test project ----------
const pom = read(path.join(testsRoot, 'pom.xml'));
if (pom) {
  const version = artifact => {
    const block = new RegExp(`<artifactId>${artifact}</artifactId>\\s*<version>([^<]+)<`).exec(pom)?.[1];
    if (!block) return pom.includes(`<artifactId>${artifact}</artifactId>`) ? 'var' : undefined;
    return /^\$\{(.+)\}$/.test(block) ? new RegExp(`<${block.slice(2, -1).replace(/\./g, '\\.')}>([^<]+)<`).exec(pom)?.[1] ?? 'var' : block;
  };
  facts.selenide = version('selenide');
  facts.cucumber = version('cucumber-java');
  facts.testng = version('testng') ?? version('cucumber-testng');
  facts.junit4 = version('cucumber-junit');
  facts.junit5 = version('cucumber-junit-platform-engine');
  facts.java = /<maven\.compiler\.(?:release|source)>([^<]+)</.exec(pom)?.[1] ?? /<release>([^<]+)</.exec(pom)?.[1];
  facts.ustPom = /<parent>/.test(pom) ? 'var' : 'yok';
  facts.modul = count(pom, /<module>/g) || undefined;
  facts.surefire = pom.includes('maven-surefire-plugin') ? 'var' : 'yok';
  facts.failsafe = pom.includes('maven-failsafe-plugin') ? 'var' : undefined;
  facts.profilSayisi = count(pom, /<profile>/g) || undefined;
} else {
  facts.pom = existsSync(path.join(testsRoot, 'build.gradle')) || existsSync(path.join(testsRoot, 'build.gradle.kts')) ? 'gradle' : 'yok';
}

const javaFiles = walk(path.join(testsRoot, settings.javaTestRoot), file => file.endsWith('.java'));
const java = javaFiles.map(read);
const all = java.join('\n');
facts.javaDosya = javaFiles.length;
facts.stepDosya = java.filter(source => /@(Given|When|Then)\(/.test(source)).length;
facts.stepSayisi = count(all, /@(Given|When|Then|And|But)\(/g);
facts.pageObject = java.filter(source => !/@(Given|When|Then)\(/.test(source) && /(byTestId|\$\(|\$\$\(|@FindBy)/.test(source)).length;
facts.kosucu = /AbstractTestNGCucumberTests/.test(all) ? 'testng' : /@RunWith\(\s*Cucumber\.class/.test(all) ? 'junit4' : /@Suite\b|@IncludeEngines/.test(all) ? 'junit5' : 'bulunamadi';
facts.glue = /glue\s*=/.test(all) ? 'kodda' : existsSync(path.join(testsRoot, settings.featureRoot, 'cucumber.properties')) || existsSync(path.join(testsRoot, settings.featureRoot, 'junit-platform.properties')) ? 'properties' : 'bulunamadi';
facts.paketDerinligi = Math.max(0, ...java.map(source => (/^package\s+([\w.]+);/m.exec(source)?.[1] ?? '').split('.').filter(Boolean).length));
facts.hookAfter = count(all, /@After\b/g);
facts.hookBefore = count(all, /@Before\b/g);

const locators = {
  byTestId: count(all, /\bbyTestId\(/g),
  shadowDeepCss: count(all, /\bshadowDeepCss\(/g),
  shadowCss: count(all, /\bshadowCss\(/g),
  css: count(all, /\$\$?\(\s*"/g),
  xpath: count(all, /\$x\(|By\.xpath\(|byXpath\(/g),
  byId: count(all, /By\.id\(|byId\(/g),
  byText: count(all, /\bbyText\(|withText\(/g),
  findBy: count(all, /@FindBy\b/g),
  executeJs: count(all, /executeJavaScript\(|executeScript\(/g)
};
facts.locator = Object.entries(locators).filter(([, value]) => value > 0).map(([name, value]) => `${name}:${value}`).join(' ') || 'yok';
facts.idNiteligiJava = ID_ATTRIBUTES.map(name => [name, count(all, new RegExp(`${name}\\b(?!-)`, 'g'))]).filter(([, value]) => value > 0).map(([name, value]) => `${name}:${value}`).join(' ') || 'yok';
facts.selenideAyar = [...new Set([...all.matchAll(/Configuration\.(\w+)\s*=/g)].map(match => match[1]))].sort().join(',') || 'yok';
facts.uzakTarayici = /Configuration\.remote\s*=|RemoteWebDriver|selenide\.remote/.test(`${all}\n${pom}`) ? 'evet' : 'hayir';
facts.girisOrtamDegiskeni = /getenv\(\s*"APP_(USERNAME|PASSWORD)"/.test(all) ? 'kullaniliyor' : 'yok';
facts.beklemeSleep = count(all, /\bsleep\(|Thread\.sleep\(/g) || undefined;
facts.iframe = count(all, /switchTo\(\)\.frame\(/g) || undefined;

const featureFiles = walk(path.join(testsRoot, settings.featureRoot), file => file.endsWith('.feature'));
const features = featureFiles.map(read).join('\n');
facts.feature = featureFiles.length;
facts.senaryo = count(features, /^\s*(Scenario|Senaryo|Scenario Outline|Senaryo taslağı)\s*:/gm);
facts.etiket = new Set(features.match(/@[\w-]+/g) ?? []).size;
facts.featureDili = /^#\s*language:\s*(\w+)/m.exec(features)?.[1] ?? 'en';

// ---------- UI project ----------
const uiRoot = process.env.HEAL_UI_ROOT;
if (uiRoot && existsSync(uiRoot)) {
  let pkg = {};
  try { pkg = JSON.parse(read(path.join(uiRoot, 'package.json'))); } catch { /* no package.json */ }
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  const known = ['react', 'react-dom', 'typescript', 'vite', 'webpack', 'single-spa', 'single-spa-react', '@module-federation/enhanced', 'qiankun',
    'styled-components', '@emotion/react', '@mui/material', 'antd', 'lit', '@testing-library/react', 'react-router-dom', 'next'];
  facts.uiBagimlilik = known.filter(name => deps[name]).map(name => `${name}=${String(deps[name]).replace(/^[\^~]/, '')}`).join(' ') || 'taninan yok';
  const uiFiles = walk(uiRoot, file => /\.(jsx|tsx|js|ts)$/.test(file) && !/\.(test|spec|stories|d)\.[jt]sx?$/.test(file), 4000);
  const ui = uiFiles.map(read).join('\n');
  facts.uiDosya = `${uiFiles.filter(file => /\.[jt]sx$/.test(file)).length} jsx/tsx, ${uiFiles.filter(file => /\.[jt]s$/.test(file)).length} js/ts${uiFiles.length >= 4000 ? ' (ilk 4000)' : ''}`;
  facts.idNiteligiUi = ID_ATTRIBUTES.map(name => [name, count(ui, new RegExp(`${name}\\b(?!-)`, 'g'))]).filter(([, value]) => value > 0).map(([name, value]) => `${name}:${value}`).join(' ') || 'hic yok';
  facts.shadowAcik = count(ui, /attachShadow\(\s*\{[^}]*mode:\s*['"]open['"]/g);
  facts.shadowKapali = count(ui, /attachShadow\(\s*\{[^}]*mode:\s*['"]closed['"]/g);
  facts.customElement = count(ui, /customElements\.define\(/g);
  facts.moduleFederation = /ModuleFederationPlugin|@module-federation|federation\(/.test(ui + read(path.join(uiRoot, 'webpack.config.js')) + read(path.join(uiRoot, 'vite.config.js')) + read(path.join(uiRoot, 'vite.config.ts'))) ? 'evet' : 'hayir';
  facts.iframeUi = count(ui, /<iframe\b/g) || undefined;
  facts.portal = count(ui, /createPortal\(/g) || undefined;
} else {
  facts.ui = uiRoot ? 'HEAL_UI_ROOT klasoru yok' : 'HEAL_UI_ROOT bos';
}

// ---------- output ----------
const clean = Object.fromEntries(Object.entries(facts).filter(([, value]) => value !== undefined && value !== ''));
console.log('PROJE PROFILI (kod, sinif adi, paket adi icermez)\n');
for (const [name, value] of Object.entries(clean)) console.log(`${name.padEnd(20)} ${value}`);
journal({ tool: 'profil', facts: clean });
