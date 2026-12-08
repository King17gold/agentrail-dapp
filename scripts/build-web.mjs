import { createHash } from 'node:crypto';
import { cp, lstat, mkdir, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const root = await realpath(new URL('../', import.meta.url));
const input = join(root, 'public');
const mobile = join(root, 'mobile');
const output = join(mobile, 'www');
if (await realpath(mobile) !== mobile) throw new Error('The mobile directory must be inside the project.');

if ((await lstat(output).catch(error => {
  if (error.code !== 'ENOENT') throw error;
}))?.isSymbolicLink()) throw new Error('Refusing to replace a symbolic link.');

await rm(output, { recursive: true, force: true });
await mkdir(output);
await cp(input, output, { recursive: true });
const walletServiceUrl = String(process.env.WALLET_SERVICE_URL || '').replace(/\/$/, '');
await writeFile(join(output, 'wallet-config.mjs'), 'export const walletServiceUrl = ' + JSON.stringify(walletServiceUrl) + ';\n');

const files = (await readdir(output, { recursive: true, withFileTypes: true }))
  .filter(file => file.isFile() && file.name !== 'sw.js')
  .map(file => join(file.parentPath ?? file.path, file.name))
  .sort();
const digest = createHash('sha256');
for (const file of files) digest.update(await readFile(file));
const worker = join(output, 'sw.js');
await writeFile(worker, (await readFile(worker, 'utf8')).replace(/shell-v\d+/, 'shell-' + digest.digest('hex').slice(0, 16)));
console.log('Built mobile/www');
