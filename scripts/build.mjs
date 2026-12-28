import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import esbuild from 'esbuild';

const DIST_DIR = path.resolve('dist');
const PUBLIC_DIR = path.resolve('public');
const ARTIFACTS_DIR = path.resolve('web-ext-artifacts');
const pkg = JSON.parse(fs.readFileSync(path.resolve('package.json'), 'utf8'));
const shouldPackage = process.argv.includes('--package');

const ENTRY_POINTS = [
  { in: 'src/background/index.ts', out: 'background.js' },
  { in: 'src/page-bridge/index.ts', out: 'page-bridge.js' },
  { in: 'src/content/inventory/index.ts', out: 'content/inventory.js' },
  { in: 'src/content/market/index.ts', out: 'content/market.js' },
  { in: 'src/content/tradeoffer/index.ts', out: 'content/tradeoffer.js' },
  { in: 'src/content/tradeoffer/list.ts', out: 'content/tradeoffers-list.js' },
  { in: 'src/content/profile/index.ts', out: 'content/profile.js' },
  { in: 'src/popup/popup.ts', out: 'popup/popup.js' },
  { in: 'src/options/options.ts', out: 'options/options.js' },
];

const STATIC_COPIES = [
  { src: 'src/content/common/styles.css', dest: 'content/styles.css' },
  { src: 'src/popup/popup.html', dest: 'popup/popup.html' },
  { src: 'src/popup/popup.css', dest: 'popup/popup.css' },
  { src: 'src/options/options.html', dest: 'options/options.html' },
  { src: 'src/options/options.css', dest: 'options/options.css' },
];

function copyDirRecursive(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

async function run() {
  fs.rmSync(DIST_DIR, { recursive: true, force: true });
  fs.mkdirSync(DIST_DIR, { recursive: true });

  copyDirRecursive(PUBLIC_DIR, DIST_DIR);

  for (const item of STATIC_COPIES) {
    const destPath = path.join(DIST_DIR, item.dest);
    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    fs.copyFileSync(path.resolve(item.src), destPath);
  }

  for (const entry of ENTRY_POINTS) {
    const outPath = path.join(DIST_DIR, entry.out);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    await esbuild.build({
      entryPoints: [path.resolve(entry.in)],
      outfile: outPath,
      bundle: true,
      format: 'iife',
      platform: 'browser',
      target: ['firefox121'],
      charset: 'utf8',
      logLevel: 'info',
      sourcemap: false,
      minify: false,
    });
  }

  console.log(`Built extension into ${DIST_DIR}`);

  if (shouldPackage) {
    fs.mkdirSync(ARTIFACTS_DIR, { recursive: true });
    const xpiName = `${pkg.name}-${pkg.version}.xpi`;
    const xpiPath = path.join(ARTIFACTS_DIR, xpiName);
    if (fs.existsSync(xpiPath)) {
      fs.unlinkSync(xpiPath);
    }
    execFileSync('zip', ['-r', '-q', xpiPath, '.'], { cwd: DIST_DIR });
    const stats = fs.statSync(xpiPath);
    console.log(`Packaged ${xpiPath} (${(stats.size / 1024).toFixed(1)} KB)`);
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
