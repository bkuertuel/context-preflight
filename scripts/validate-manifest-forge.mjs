// Runs the official @forge/manifest validator (the same package the Forge CLI uses) offline.
// "forge lint" itself needs a registered app, so this is the closest offline check.
import { readFileSync } from 'node:fs';
import pkg from '@forge/manifest';

const { validate } = pkg;
const version = JSON.parse(readFileSync('node_modules/@forge/manifest/package.json', 'utf8')).version;
const result = await validate(false, 'manifest.yml');
console.log(`@forge/manifest ${version}: success=${result.success}`);
for (const e of result.errors || []) {
  console.log(`- [${e.level || 'error'}] ${e.message}${e.reference ? ` (${e.reference})` : ''}`);
}
process.exit(result.success ? 0 : 1);
