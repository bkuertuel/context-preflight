// Bundles both UI Kit entry points with esbuild to catch syntax and import errors without a Forge site.
// Forge itself bundles these files on "forge deploy"; this is only an offline early warning.
import { build } from 'esbuild';

const entries = ['src/frontend/issue-panel.jsx', 'src/frontend/project-page.jsx'];
let failed = false;
for (const entry of entries) {
  try {
    const res = await build({
      entryPoints: [entry],
      bundle: true,
      write: false,
      format: 'esm',
      jsx: 'transform',
      loader: { '.js': 'jsx' },
      external: ['react', '@forge/react', '@forge/bridge'],
      logLevel: 'silent',
    });
    console.log(`OK   ${entry} (${res.outputFiles[0].contents.length} bytes, ${res.warnings.length} warnings)`);
  } catch (e) {
    failed = true;
    console.log(`FAIL ${entry}\n${e.message}`);
  }
}
// Backend: bundle index.js with real dependencies to make sure every import resolves.
try {
  const res = await build({
    entryPoints: ['src/index.js'],
    bundle: true,
    write: false,
    platform: 'node',
    format: 'esm',
    logLevel: 'silent',
  });
  console.log(`OK   src/index.js (${res.outputFiles[0].contents.length} bytes)`);
} catch (e) {
  failed = true;
  console.log(`FAIL src/index.js\n${e.message}`);
}
process.exit(failed ? 1 : 0);
