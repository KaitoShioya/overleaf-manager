import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import AdmZip from 'adm-zip';
import { isEditableTextBuffer } from '@aloth/olcli';

const cloud = 'refs/heads/cloud';
const fail = message => { throw new Error(message); };

function checkPath(path) {
  for (const part of path.split('/')) {
    if (!part || /[\\<>:"|?*\x00-\x1f]|[. ]$|^ |^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(part)
      || /^(?:\.git|git~\d+|\.olauth|\.env(?:\..*)?)$/i.test(part)) {
      fail('Unsafe or unsupported path: ' + JSON.stringify(path));
    }
  }
}

export function unpack(zip) {
  const files = new Map();
  const names = new Set();
  for (const entry of new AdmZip(zip).getEntries()) {
    if (entry.isDirectory) continue;
    const path = entry.entryName;
    checkPath(path);
    const key = path.normalize().toLowerCase();
    if (names.has(key)) fail('Duplicate file on Windows: ' + path);
    names.add(key);
    files.set(path, entry.getData());
  }
  if (!files.size) fail('Refusing an empty project');
  return files;
}

export function project(root, id) {
  if (!/^[0-9a-f]{24}$/.test(id)) fail('Expected a 24-character Overleaf project ID');
  const dir = join(root, 'projects', id);
  const dotGit = join(dir, '.git');
  const url = 'https://www.overleaf.com/project/' + id;
  const raw = (args, options = {}) => execFileSync('git', ['-c', 'core.quotepath=false', ...args],
    { cwd: dir, windowsHide: true, stdio: 'pipe', maxBuffer: 512 * 1024 * 1024, ...options });
  const git = (...args) => raw(args).toString().trim();
  const rev = name => git('rev-parse', '--verify', '--end-of-options', name + '^{commit}');
  const hasRef = ref => !!git('for-each-ref', '--format=%(objectname)', ref);
  const ancestor = (a,b) => git('merge-base', a,b) === a;
  const changes = (a,b) => git('diff','--no-renames','--name-status',a,b,'--');

  function open() {
    if (!existsSync(dotGit) || !lstatSync(dotGit).isDirectory() ||
        git('config', '--local', '--get', 'overleaf.url') !== url) fail('Use pull first: ' + id);
    if (git('branch', '--show-current') !== 'main') fail('Switch to main first');
  }

  function clean() {
    if (git('status','--porcelain','--untracked-files=all','--ignored') ||
        ['MERGE_HEAD','CHERRY_PICK_HEAD','REVERT_HEAD','rebase-merge','rebase-apply'].some(p => existsSync(join(dotGit,p)))) {
      fail('Working tree is not clean. Check git status --ignored and commit or move your changes first.');
    }
  }

  // Build a tree without staging anything in the user's index or executing project filters.
  function snapshot(files) {
    const tmp = mkdtempSync(join(dotGit, 'snapshot-'));
    try {
      const work = join(tmp, 'files');
      for (const [path, bytes] of files) {
        const target = join(work, path);
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, bytes, { flag: 'wx' });
      }
      const options = { cwd: work, env: { ...process.env, GIT_DIR: dotGit, GIT_WORK_TREE: work,
        GIT_INDEX_FILE: join(tmp, 'index') } };
      raw(['add','--force','--all','--','.'], options);
      return raw(['write-tree'], options).toString().trim();
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }

  function init() {
    mkdirSync(dirname(dir), { recursive: true });
    mkdirSync(dir);
    git('init','-b','main','.');
    git('config','--local','overleaf.url',url);
    git('config','--local','core.autocrlf','false');
    git('config','--local','core.filemode','false');
    git('config','--local','core.longpaths','true');
    writeFileSync(join(dotGit,'info','attributes'), '* -text -filter -ident -working-tree-encoding\n');
  }

  function backup() {
    open();
    clean();
    const stamp = new Date().toISOString().replace(/[:.]/g,'-');
    const file = join(root,'artifacts',id + '-' + stamp + '.bundle');
    mkdirSync(dirname(file), { recursive: true });
    git('bundle','create',file,'--branches','--tags','HEAD');
    git('bundle','verify',file);
    return file;
  }

  function recover(file) {
    if (existsSync(dir)) fail('Destination already exists. Recovery needs an unused project directory.');
    if (!basename(file).startsWith(id + '-') || !file.endsWith('.bundle') || !lstatSync(file).isFile()) {
      fail('Expected a local bundle for ' + id);
    }
    init();
    git('bundle','verify',file);
    git('fetch','--no-tags',file,'refs/heads/main','refs/heads/cloud:' + cloud);
    git('switch','-C','main','FETCH_HEAD');
    return 'Recovered main ' + rev('HEAD') + ' and cloud ' + rev(cloud);
  }

  function pull(zip) {
    const files = unpack(zip);
    if (!existsSync(dir)) init();
    open();
    clean();
    const tree = snapshot(files);
    const old = hasRef(cloud) ? rev(cloud) : '';
    if (!old && hasRef('refs/heads/main')) fail('Missing cloud baseline');
    if (!old || git('rev-parse',old+'^{tree}') !== tree) {
      const commit = git('commit-tree',tree,...(old ? ['-p',old] : []),'-m','Import from ' + url);
      git('update-ref',cloud,commit,old);
    }
    const remote = rev(cloud);
    if (!hasRef('refs/heads/main')) {
      git('switch','-C','main',remote);
    } else {
      const head = rev('HEAD');
      if (ancestor(head,remote)) git('merge','--ff-only',remote);
      else if (!ancestor(remote,head)) fail('Changes on both sides. Review and merge cloud into main.');
    }
    return files.size + ' files, cloud ' + remote.slice(0,10);
  }

  function restore(ref, apply) {
    open();
    clean();
    if (!ref) fail('Specify a Git revision');
    const target = rev(ref);
    const head = rev('HEAD');
    const diff = changes(head,target);
    if (!diff || !apply) return diff || 'No changes';
    const commit = git('commit-tree',git('rev-parse',target+'^{tree}'),'-p',head,'-m','Restore ' + target);
    git('merge','--ff-only',commit);
    return 'Restored locally at ' + commit + '\n' + diff;
  }

  async function push(client, { apply = false, allowDelete = false } = {}) {
    open();
    clean();
    const base = rev(cloud);
    const head = rev('HEAD');
    if (!ancestor(base, head)) fail('Merge cloud into main first');
    const before = unpack(await client.downloadProject(id));
    const live = snapshot(before);
    const tree = git('rev-parse', head+'^{tree}');
    if (live === tree) {
      if (apply && head !== base) git('update-ref',cloud,head,base);
      return 'Cloud matches HEAD';
    }
    if (live !== git('rev-parse', base+'^{tree}')) fail('Cloud has changed. Run pull first.');
    const diff = changes(base,head);
    const removed = [];
    const uploads = [];
    const paths = raw(['diff','--no-renames','--name-only','-z',base,head,'--']).toString().split('\0').filter(Boolean);
    const entries = git('ls-tree','-r','-z',head).split('\0').filter(Boolean);
    if (!entries.length) fail('Refusing to publish an empty project');
    const blobs = new Map();
    for (const entry of entries) {
      const match = /^100644 blob ([a-f0-9]+)\t(.+)$/.exec(entry);
      if (!match) fail('Only regular files can be published');
      checkPath(match[2]);
      blobs.set(match[2],match[1]);
    }
    for (const path of paths) {
      if (!blobs.has(path)) removed.push(path);
      else uploads.push(path);
    }
    if (!apply) return diff;
    if (removed.length && !allowDelete) fail('Review removals and use --allow-delete explicitly');
    for (const path of uploads) {
      const was = before.get(path);
      const result = await client.pushFileOt(id,path,raw(['cat-file','blob',blobs.get(path)]),{
        baseContent: was && isEditableTextBuffer(was) ? was.toString('utf8') : undefined,
        requireBaseForExisting: true
      });
      if (result.success === false) fail('Failed to upload ' + path);
    }
    for (const path of removed) await client.deleteByPath(id,path);
    if (snapshot(unpack(await client.downloadProject(id))) !== tree) {
      fail('Verification failed. Run pull and review cloud before retrying.');
    }
    git('update-ref',cloud,head,base);
    return 'Verified ' + head + '\n' + diff;
  }

  // Read the saved draft, including new files, without touching the real index.
  function reviewFiles(compare) {
    open();
    if (git('ls-files','--unmerged')) fail('Resolve merge conflicts before building the PDF');
    const current = new Map();
    const paths = raw(['ls-files','-z','--cached','--others','--exclude-standard']).toString();
    for (const path of paths.split('\0').filter(Boolean)) {
      checkPath(path);
      let file = dir;
      for (const part of path.split('/')) {
        file = join(file, part);
        if (lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink()) fail('Unsupported link: ' + path);
      }
      if (existsSync(file) && lstatSync(file).isFile()) current.set(path, readFileSync(file));
    }
    if (!compare) return { current };
    const base = rev(cloud);
    const before = unpack(raw(['archive','--format=zip',base]));
    return { current, before, base };
  }

  return { dir, pull, push, restore, backup, recover, reviewFiles };
}
