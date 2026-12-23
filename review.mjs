import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { project } from './repository.mjs';

const usage = 'node review.mjs preview|diff [--project ID] [--viewer chrome|edge|default|none] [--root main.tex]';
const viewers = ['chrome', 'edge', 'default', 'none'];

function projects(root) {
  const dir = join(root, 'projects');
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter(p => p.isDirectory() && /^[a-f0-9]{24}$/.test(p.name) && existsSync(join(dir, p.name, '.git')))
    .map(p => p.name).sort();
}

async function selectProject(root, requested) {
  const ids = projects(root);
  if (!ids.length) throw new Error('原稿がありません。AI Agent に Overleaf からの取り込みを依頼してください。');
  if (requested) {
    if (!ids.includes(requested)) throw new Error('指定されたプロジェクトが見つかりません。');
    return requested;
  }
  if (ids.length === 1) return ids[0];

  ids.forEach((id, index) => {
    const files = readdirSync(join(root, 'projects', id)).filter(f => /\.tex$/i.test(f));
    console.log('  ' + (index + 1) + '. ' + id + '  ' + files.join(', '));
  });
  console.log('プロジェクト番号を入力してください。');
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    for await (const answer of rl) {
      const id = ids[Number(answer.trim()) - 1];
      if (id) return id;
      console.log('一覧の番号を入力してください。');
    }
    throw new Error('プロジェクトが未選択です。--project ID で指定できます。');
  } finally {
    rl.close();
  }
}

export function mainTex(files, requested) {
  if (requested) {
    if (!files.has(requested) || !/\.tex$/i.test(requested)) throw new Error('指定された .tex がありません。');
    return requested;
  }
  const roots = [...files.keys()].filter(name => /\.tex$/i.test(name) &&
    /^\s*\\documentclass\b/m.test(files.get(name).toString('utf8')));
  if (roots.includes('main.tex')) return 'main.tex';
  if (roots.length === 1) return roots[0];
  throw new Error('ルート文書を --root ファイル名.tex で指定してください。候補 ' + roots.join(', '));
}

function materialize(dir, files) {
  for (const [name, bytes] of files) {
    const path = join(dir, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, bytes, { flag: 'wx' });
  }
}

function runTool(name, args, cwd) {
  try {
    return execFileSync(name, args, {
      cwd, windowsHide: true, stdio: 'pipe', timeout: 300000, maxBuffer: 64 * 1024 * 1024,
      env: { ...process.env, NoDefaultCurrentDirectoryInExePath: '1', openin_any: 'p', openout_any: 'p' },
    });
  } catch (e) {
    if (e.code === 'ENOENT') throw new Error(name + ' が見つかりません。TeX Live と PATH を確認してください。');
    const log = [e.stdout, e.stderr].map(b => b?.toString() ?? '').join('\n');
    const error = log.match(/^! [^\n]*(?:\n[^\n]*){0,6}/m)?.[0] ?? log.slice(-1400);
    throw new Error(name + ' に失敗しました。\n' + (error || e.message));
  }
}

// Build only in a disposable copy. Publish the PDF after a successful compilation.
export function buildPdf(root, id, mode, requestedRoot) {
  if (!['preview', 'diff'].includes(mode)) throw new Error(usage);
  const { current, before, base } = project(root, id).reviewFiles(mode === 'diff');
  const file = mainTex(current, requestedRoot);
  const output = join(root, 'artifacts', id);
  mkdirSync(output, { recursive: true });
  const target = join(output, mode + '.pdf');
  const temp = mkdtempSync(join(output, '.build-'));
  try {
    const draft = join(temp, 'draft');
    materialize(draft, current);
    if (before) {
      console.log('比較元 cloud ' + base.slice(0, 10));
      const oldFile = before.has(file) ? file : mainTex(before);
      materialize(join(temp, 'cloud'), before);
      const diff = runTool('latexdiff', [
        '--type=UNDERLINE', '--flatten', '--encoding=utf8', 'cloud/' + oldFile, 'draft/' + file,
      ], temp);
      if (!diff.includes('\\begin{document}')) throw new Error('latexdiff が本文を出力できませんでした。');
      if (!/\\DIF(?:add|del)begin\b/.test(diff.toString('utf8').replace(/^[\s\S]*?\\begin\{document\}/, ''))) {
        console.log('本文の差分は検出されませんでした。図版や文献の変更は Git でも確認してください。');
      }
      writeFileSync(join(draft, file), diff);
    }
    console.log('コンパイル中 ' + id + ' / ' + file);
    const out = mkdtempSync(join(draft, 'build-'));
    runTool('latexmk', [
      '-norc', '-pdf', '-no-shell-escape', '-interaction=nonstopmode', '-halt-on-error',
      '-outdir=' + basename(out), './' + file,
    ], draft);
    const stem = basename(file).replace(/\.tex$/i, '');
    // Earlier latexmk passes can report unresolved references that BibTeX later resolves.
    const log = readFileSync(join(out, stem + '.log'), 'utf8');
    if (/undefined (references|citations)|(?:Citation|Reference).*undefined/i.test(log)) {
      console.warn('未解決の引用または参照があります。PDF を確認してください。');
    }
    const pdf = join(out, stem + '.pdf');
    if (!readFileSync(pdf).subarray(0, 5).equals(Buffer.from('%PDF-'))) throw new Error('PDF の生成に失敗しました。');
    renameSync(pdf, target);
    return target;
  } finally {
    rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

export function viewerCommand(viewer, file, env = process.env, exists = existsSync) {
  if (viewer === 'none') return null;
  if (viewer === 'default') {
    return [join(env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
      ['-NoProfile', '-NonInteractive', '-Command', 'Start-Process -FilePath $env:OL_REVIEW_FILE']];
  }
  const browser = { chrome: 'Google/Chrome/Application/chrome.exe', edge: 'Microsoft/Edge/Application/msedge.exe' }[viewer];
  const path = [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA]
    .filter(Boolean).map(dir => join(dir, browser)).find(exists);
  if (!path) throw new Error(viewer + ' が見つかりません。--viewer default で既定のアプリを使えます。');
  // The regular Chrome profile may hand PDF URLs to Acrobat. Guest mode
  // uses Chrome's built-in viewer without changing the user's settings.
  const url = pathToFileURL(file).href;
  return [path, viewer === 'chrome' ? ['--guest', url] : [url]];
}

export async function openPdf(viewer, file) {
  const command = viewerCommand(viewer, file);
  if (!command) return;
  const [program, args] = command;
  if (viewer === 'default') {
    execFileSync(program, args, { windowsHide: true, env: { ...process.env, OL_REVIEW_FILE: file } });
    return;
  }
  const child = spawn(program, args, { detached: true, stdio: 'ignore' });
  await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('spawn', resolve);
  });
  child.unref();
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { viewer: { type: 'string' }, project: { type: 'string' }, root: { type: 'string' }, help: { type: 'boolean' } },
  });
  if (values.help) return console.log(usage);
  const viewer = values.viewer ?? process.env.OL_VIEWER ?? 'chrome';
  if (!viewers.includes(viewer) || positionals.length !== 1 || !['diff', 'preview'].includes(positionals[0])) {
    throw new Error(usage);
  }
  const id = await selectProject(import.meta.dirname, values.project);
  const file = buildPdf(import.meta.dirname, id, positionals[0], values.root);
  console.log(file);
  await openPdf(viewer, file);
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
