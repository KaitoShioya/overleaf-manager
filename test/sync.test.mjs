import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import AdmZip from 'adm-zip';
import { project, unpack } from '../repository.mjs';

const id = '123456789012345678901234';
const image = Buffer.from([0,255,10,13]);
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(),'ol test 原稿-'));
  t.after(() => rmSync(root,{recursive:true,force:true}));
  const repo = project(root,id);
  const git = (...args) => execFileSync('git',args,{cwd:repo.dir,windowsHide:true,stdio:'pipe'}).toString().trim();
  const put = (name,data) => writeFileSync(join(repo.dir,name),data);
  const save = () => { git('add','-A'); git('commit','-m','edit'); };
  const files = new Map([['main.tex',Buffer.from('first\n')],['図 1/test.pdf',image]]);
  const zip = () => {
    const data = new AdmZip();
    for (const [name,bytes] of files) data.addFile(name,bytes);
    return data.toBuffer();
  };
  const client = {
    async downloadProject() { return zip(); },
    async pushFileOt(pid,name,bytes,opts) {
      assert.equal(pid,id);
      if (name === 'main.tex') assert.equal(opts.baseContent,files.get(name).toString());
      files.set(name,bytes);
      return { success:true };
    },
    async deleteByPath(pid,name) { assert.equal(pid,id); files.delete(name); },
  };
  repo.pull(zip());
  return {repo,git,put,save,client,files,zip};
}

test('import, preview, publish and restore preserve binary files and commits', async t => {
  const {repo,git,put,save,client,files,zip} = fixture(t);
  const first = git('rev-parse','HEAD');
  repo.pull(zip());
  assert.equal(git('rev-list','--count','HEAD'),'1');
  assert.deepEqual(readFileSync(join(repo.dir,'図 1/test.pdf')),image);
  put('main.tex','second\n');
  put('notes.bib','new');
  save();
  assert.match(await repo.push(client),/notes.bib/);
  assert.equal(files.has('notes.bib'),false);
  await repo.push(client,{apply:true});
  assert.equal(files.get('main.tex').toString(),'second\n');
  assert.match(repo.restore(first,false),/notes.bib/);
  assert.equal(git('rev-list','--count','HEAD'),'2');
  repo.restore(first,true);
  assert.equal(git('rev-parse','HEAD^{tree}'),git('rev-parse',first+'^{tree}'));
  assert.equal(git('rev-list','--count','HEAD'),'3');
  await assert.rejects(repo.push(client,{apply:true}),/allow-delete/);
  assert.equal(files.get('main.tex').toString(),'second\n');
  await repo.push(client,{apply:true,allowDelete:true});
  assert.equal(files.has('notes.bib'),false);
  assert.equal(files.get('main.tex').toString(),'first\n');
  assert.equal(git('status','--porcelain'),'');
});

test('cloud updates fast-forward only, concurrent edits and local changes are protected', async t => {
  const {repo,git,put,save,client,files,zip} = fixture(t);
  files.set('main.tex',Buffer.from('remote'));
  repo.pull(zip());
  assert.equal(git('show','HEAD:main.tex'),'remote');
  put('local.tex','local');
  assert.throws(()=>repo.pull(zip()),/not clean/);
  assert.throws(()=>repo.restore('HEAD~1',true),/not clean/);
  save();
  files.set('main.tex',Buffer.from('conflict'));
  await assert.rejects(repo.push(client,{apply:true}),/Cloud has changed/);
  assert.throws(()=>repo.pull(zip()),/both sides/);
  assert.equal(git('show','cloud:main.tex'),'conflict');
  assert.equal(git('show','main:main.tex'),'remote');
  await assert.rejects(repo.push(client,{apply:true}),/Merge cloud/);
  assert.equal(files.has('local.tex'),false);
});

test('unverified uploads never advance cloud', async t => {
  const {repo,git,save,client} = fixture(t);
  unlinkSync(join(repo.dir,'main.tex'));
  save();
  client.deleteByPath = async () => {};
  await assert.rejects(repo.push(client,{apply:true,allowDelete:true}),/Verification failed/);
  assert.notEqual(git('rev-parse','HEAD'),git('rev-parse','cloud'));
});

test('reject unsafe archives and invalid project ids', () => {
  assert.throws(()=>project('.', '../bad'),/project ID/);
  const zip = new AdmZip();
  zip.addFile('.git/config',Buffer.from('bad'));
  assert.throws(()=>unpack(zip.toBuffer()),/Unsafe/);
});

test('recover main and cloud independently from a Git bundle without network access', t => {
  const {repo,git,put,save} = fixture(t);
  put('main.tex','local only');
  save();
  const file = repo.backup();
  assert.throws(()=>repo.recover(file),/already exists/);
  const dest = mkdtempSync(join(tmpdir(),'ol-recovery-'));
  t.after(()=>rmSync(dest,{recursive:true,force:true}));
  const copy = project(dest,id);
  copy.recover(file);
  for (const ref of ['main','cloud']) {
    assert.equal(git('-C',copy.dir,'rev-parse',ref),git('rev-parse',ref));
  }
  assert.equal(git('-C',copy.dir,'status','--porcelain'),'');
  assert.deepEqual(readFileSync(join(copy.dir,'図 1/test.pdf')),image);
});
