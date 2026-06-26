const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { minify: minifyHTML } = require('html-minifier-terser');
const { minify: minifyJS } = require('terser');

const SRC = __dirname;
const DIST = path.join(__dirname, 'dist');

const STATIC_ASSETS = [
  'logo.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
];

function contentHash(filePath) {
  const buf = fs.readFileSync(filePath);
  return crypto.createHash('md5').update(buf).digest('hex').slice(0, 8);
}

function hashedName(relPath, hash) {
  const ext = path.extname(relPath);
  const base = relPath.slice(0, -ext.length);
  return `${base}.${hash}${ext}`;
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function cleanDist() {
  fs.rmSync(DIST, { recursive: true, force: true });
  ensureDir(DIST);
}

async function build() {
  console.log('Cleaning dist/ ...');
  cleanDist();

  // --- 1. Hash and copy static assets ---
  const hashMap = {};
  for (const asset of STATIC_ASSETS) {
    const srcFile = path.join(SRC, asset);
    if (!fs.existsSync(srcFile)) {
      console.warn(`  SKIP (not found): ${asset}`);
      continue;
    }
    const hash = contentHash(srcFile);
    const hashed = hashedName(asset, hash);
    hashMap[asset] = hashed;

    const destFile = path.join(DIST, hashed);
    ensureDir(path.dirname(destFile));
    fs.copyFileSync(srcFile, destFile);
    console.log(`  ${asset} -> ${hashed}`);
  }

  // --- 2. Process index.html ---
  let html = fs.readFileSync(path.join(SRC, 'index.html'), 'utf8');

  for (const [original, hashed] of Object.entries(hashMap)) {
    html = html.replaceAll(original, hashed);
  }

  html = await minifyHTML(html, {
    collapseWhitespace: true,
    removeComments: true,
    removeRedundantAttributes: true,
    removeEmptyAttributes: true,
    minifyCSS: true,
    minifyJS: { compress: true, mangle: true },
  });

  fs.writeFileSync(path.join(DIST, 'index.html'), html);
  console.log(`  index.html minified`);

  // --- 3. Process manifest.json ---
  let manifest = fs.readFileSync(path.join(SRC, 'manifest.json'), 'utf8');

  for (const [original, hashed] of Object.entries(hashMap)) {
    manifest = manifest.replaceAll(original, hashed);
  }

  fs.writeFileSync(path.join(DIST, 'manifest.json'), JSON.stringify(JSON.parse(manifest)));
  console.log(`  manifest.json minified`);

  // --- 4. Process sw.js ---
  let sw = fs.readFileSync(path.join(SRC, 'sw.js'), 'utf8');

  for (const [original, hashed] of Object.entries(hashMap)) {
    sw = sw.replaceAll(original, hashed);
  }

  // Bump the cache name so browsers pick up the new hashed assets
  const buildHash = crypto.createHash('md5')
    .update(Object.values(hashMap).sort().join(','))
    .digest('hex').slice(0, 6);
  sw = sw.replace(/const CACHE_NAME\s*=\s*'[^']*'/, `const CACHE_NAME='deertha-motors-${buildHash}'`);

  const swResult = await minifyJS(sw, { compress: true, mangle: true });
  fs.writeFileSync(path.join(DIST, 'sw.js'), swResult.code);
  console.log(`  sw.js minified`);

  // --- Summary ---
  console.log('\nBuild complete! dist/ contents:');
  printTree(DIST, '  ');
}

function printTree(dir, indent) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      console.log(`${indent}${entry.name}/`);
      printTree(full, indent + '  ');
    } else {
      const size = fs.statSync(full).size;
      const kb = (size / 1024).toFixed(1);
      console.log(`${indent}${entry.name}  (${kb} KB)`);
    }
  }
}

build().catch(err => {
  console.error('Build failed:', err);
  process.exit(1);
});
