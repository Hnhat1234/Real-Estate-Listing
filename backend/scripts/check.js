const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.join(__dirname, '..');

function checkDirectory(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) checkDirectory(file);
    else if (entry.name.endsWith('.js')) checkFile(file);
  }
}

function checkFile(file) {
  const result = spawnSync(process.execPath, ['--check', file], { stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`Syntax check failed: ${path.relative(root, file)}`);
}

for (const file of fs.readdirSync(root).filter((name) => name.endsWith('.js'))) checkFile(path.join(root, file));
checkDirectory(path.join(root, 'src'));
checkDirectory(__dirname);
checkDirectory(path.join(root, '../scripts'));
console.log('Backend syntax checks passed.');
