// Makes the app people run: windows/dist/Pixel Cat-win32-x64 (and a zip of it).
// Works from Linux or Windows; build the helper first (build-helper.sh).
//
// The shared code stays where it is in the repo. Here it is copied, in the same
// layout, next to the Windows code, so every import path stays the same.
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {packager} from '@electron/packager';

const repo = fileURLToPath(new URL('../../', import.meta.url));
const windows = path.join(repo, 'windows');
const stage = path.join(windows, 'build', 'stage');
const dist = path.join(windows, 'dist');
const pkg = JSON.parse(fs.readFileSync(path.join(windows, 'package.json'), 'utf8'));
const electron = JSON.parse(fs.readFileSync(path.join(windows, 'node_modules/electron/package.json'), 'utf8'));

// Only what the app uses: no Linux parts, tests, settings or keys.
const PARTS = [
  'pixel-cat@jayesh/core',
  'pixel-cat@jayesh/sprites',
  ...['mind', 'brain', 'budget', 'config', 'permissions', 'persona', 'fakeEngine'].map(f => `agent/${f}.js`),
  'windows/src',
  'windows/assets',
  'windows/bin/pixel-cat-helper.exe',
];

if (!fs.existsSync(path.join(windows, 'bin/pixel-cat-helper.exe'))) {
  console.error('Build the helper first: sh windows/scripts/build-helper.sh');
  process.exit(1);
}

fs.rmSync(stage, {recursive: true, force: true});
for (const part of PARTS)
  fs.cpSync(path.join(repo, part), path.join(stage, part), {recursive: true});
const {scripts, ...app} = pkg;
fs.writeFileSync(path.join(stage, 'package.json'),
  JSON.stringify({...app, main: 'windows/src/main.js'}, null, 2));
fs.copyFileSync(path.join(windows, 'package-lock.json'), path.join(stage, 'package-lock.json'));

console.log('Fetching the Windows version of the thinking engine...');
execFileSync('npm', ['ci', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund', '--os=win32', '--cpu=x64'],
  {cwd: stage, stdio: 'inherit', shell: process.platform === 'win32'});
fs.rmSync(path.join(stage, 'package-lock.json'));

const [folder] = await packager({
  dir: stage,
  out: dist,
  name: 'Pixel Cat',
  platform: 'win32',
  arch: 'x64',
  electronVersion: electron.version,
  icon: path.join(windows, 'assets/icon.ico'),
  appVersion: pkg.version,
  win32metadata: {FileDescription: 'Pixel Cat', ProductName: 'Pixel Cat', CompanyName: 'Pixel Cat'},
  asar: false,       // the helper and the engine are programs: they must be real files
  prune: false,      // already only what is needed
  overwrite: true,
});

const zip = path.join(dist, `Pixel-Cat-${pkg.version}-windows-x64.zip`);
fs.rmSync(zip, {force: true});
if (process.platform === 'win32')
  execFileSync('tar', ['-a', '-cf', zip, path.basename(folder)], {cwd: dist});
else
  execFileSync('zip', ['-qr', zip, path.basename(folder)], {cwd: dist});
console.log(`\nReady: ${zip} (${Math.round(fs.statSync(zip).size / 1e6)} MB)`);
