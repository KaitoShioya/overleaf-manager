import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import AdmZip from 'adm-zip';
import { project } from '../repository.mjs';
import { buildPdf, mainTex, viewerCommand } from '../review.mjs';

const id = '123456789012345678901234';
const document = String.raw`\documentclass{article}
\begin{document}
\input{part}
\end{document}
`;

function draft(t) {
  const root = mkdtempSync(join(tmpdir(), 'review test-'));
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 3 }));
  const repo = project(root, id);
  const zip = new AdmZip();
  zip.addFile('paper.tex', Buffer.from(document));
  zip.addFile('part.tex', Buffer.from('Original version.\n'));
  repo.pull(zip.toBuffer());
  writeFileSync(join(repo.dir, 'part.tex'), 'Revised version.\n');
  return { root, repo };
}

test('auto-detect the main document and reject ambiguous or unrelated inputs', () => {
  const files = new Map([['paper.tex', Buffer.from(document)], ['part.tex', Buffer.from('% \\documentclass{x}')]]);
  assert.equal(mainTex(files), 'paper.tex');
  files.set('other.tex', Buffer.from(document));
  assert.throws(() => mainTex(files), /--root/);
  assert.equal(mainTex(files, 'other.tex'), 'other.tex');
  assert.throws(() => mainTex(files, '../other.tex'));
  files.set('main.tex', Buffer.from(document));
  assert.equal(mainTex(files), 'main.tex');
});

test('browser selection and local file URLs work with spaces, # and Japanese paths', () => {
  const env = { ProgramFiles: 'Programs', SystemRoot: 'Windows' };
  const path = join(tmpdir(), '日本語 #1.pdf');
  const [app, args] = viewerCommand('chrome', path, env, () => true);
  assert.ok(app.endsWith('chrome.exe'));
  assert.deepEqual(args, ['--guest', pathToFileURL(path).href]);
  const [edge, edgeArgs] = viewerCommand('edge', path, env, () => true);
  assert.ok(edge.endsWith('msedge.exe'));
  assert.deepEqual(edgeArgs, [pathToFileURL(path).href]);
  assert.match(viewerCommand('default', path, env)[0], /powershell.exe$/);
  assert.equal(viewerCommand('none', path), null);
  assert.throws(() => viewerCommand('chrome', path, env, () => false), /--viewer default/);
});

test('review compares saved edits and new files against cloud without staging', t => {
  const { repo } = draft(t);
  writeFileSync(join(repo.dir,'added.tex'), 'New section');
  const { current, before } = repo.reviewFiles(true);
  assert.equal(current.get('part.tex').toString(), 'Revised version.\n');
  assert.equal(current.get('added.tex').toString(), 'New section');
  assert.equal(before.get('part.tex').toString(), 'Original version.\n');
  assert.equal(before.has('added.tex'), false);
  assert.equal(execFileSync('git', ['diff','--cached','--name-only'], {cwd:repo.dir,stdio:'pipe'}).length, 0);
});

// TeX Live and pdftotext are optional on machines running only synchronization tests.
test('PDFs show included edits, isolate builds and retain the last good version on failure',
  { skip: process.env.OL_TEST_TEX !== '1' }, t => {
    const { root, repo } = draft(t);
    const preview = buildPdf(root, id, 'preview');
    const diff = buildPdf(root, id, 'diff');
    const text = file => execFileSync('pdftotext', [file, '-'], {encoding:'utf8'});
    assert.match(text(preview), /Revised/);
    assert.doesNotMatch(text(preview), /Original/);
    assert.match(text(diff), /Original/);
    assert.match(text(diff), /Revised/);
    const good = readFileSync(preview);
    writeFileSync(join(repo.dir, 'part.tex'), '\\undefinedReviewCommand');
    assert.throws(() => buildPdf(root, id, 'preview'), /latexmk/);
    assert.deepEqual(readFileSync(preview), good);
    assert.deepEqual(readdirSync(join(root,'artifacts',id)).sort(), ['diff.pdf','preview.pdf']);
    assert.deepEqual(readdirSync(repo.dir).sort(), ['.git','paper.tex','part.tex']);
  });
