import { OverleafClient, getSessionCookie, getSessionCookieName, getBaseUrl } from '@aloth/olcli';
import { project } from './repository.mjs';
import { resolve } from 'node:path';

const root = import.meta.dirname;
process.chdir(root);
const [command, arg, ...args] = process.argv.slice(2);
const usage = [
  'node ol.mjs list',
  'node ol.mjs pull ID|URL|--all',
  'node ol.mjs push ID|URL [--apply] [--allow-delete]',
  'node ol.mjs restore ID|URL REV [--apply]',
  'node ol.mjs backup ID|URL',
  'node ol.mjs recover ID|URL BUNDLE',
  'npm.cmd run ol -- auth --browser',
].join('\n');

async function connect() {
  if (getBaseUrl() !== 'https://www.overleaf.com') throw new Error('Expected www.overleaf.com');
  const cookie = getSessionCookie();
  if (!cookie) throw new Error('Sign in with npm.cmd run ol -- auth --browser');
  const client = await OverleafClient.fromSessionCookie(cookie,getBaseUrl(),getSessionCookieName());
  client.setGlobalTimeout(120000);
  return client;
}

async function run() {
  if (!command || command === '--help') return console.log(usage);
  if (command === 'list' && !arg) {
    for (const {id,name} of await (await connect()).listProjects()) console.log(id, JSON.stringify(name));
    return;
  }
  if (command === 'pull' && arg && !args.length) {
    const client = await connect();
    const projects = arg === '--all' ? await client.listProjects() : [{id: parseId(arg)}];
    for (const {id,name} of projects) {
      try {
        const repo = project(root,id);
        console.log(id, JSON.stringify(name || ''), repo.pull(await client.downloadProject(id)));
      } catch (error) {
        console.error(id, error.message);
        process.exitCode = 1;
      }
    }
    return;
  }
  if (!arg) throw new Error(usage);
  const repo = project(root,parseId(arg));
  const apply = args.includes('--apply');
  if (command === 'backup' && !args.length) {
    console.log(repo.backup());
  } else if (command === 'recover' && args.length === 1) {
    console.log(repo.recover(resolve(args[0])));
  } else if (command === 'push' && args.every(a => ['--apply','--allow-delete'].includes(a))) {
    console.log(await repo.push(await connect(),{apply,allowDelete:args.includes('--allow-delete')}));
  } else if (command === 'restore' && args.length === (apply ? 2 : 1) && !args[0].startsWith('-')) {
    console.log(repo.restore(args[0],apply));
  } else throw new Error(usage);
}

function parseId(value) {
  return value.replace(/^https:\/\/www\.overleaf\.com\/project\//,'').replace(/\/$/,'');
}

run().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
