// Turns the service's TypeScript into plain JavaScript in `dist/`, for hosts that do not run
// TypeScript files as they are. Node built-ins only: Node removes the types itself.
//
//   node services/api/build.mjs
//
// The output is not committed. Tests are left out.
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { fileURLToPath } from 'node:url';

const source = fileURLToPath(new URL('./src/', import.meta.url));
const target = fileURLToPath(new URL('./dist/', import.meta.url));

await rm(target, { recursive: true, force: true });
await mkdir(target, { recursive: true });

const files = (await readdir(source)).filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'));
for (const name of files) {
  const plain = stripTypeScriptTypes(await readFile(source + name, 'utf8'))
    // Imports name the TypeScript files. The output files end in .js.
    .replace(/(from\s+['"]\.\.?\/[^'"]+)\.ts(['"])/g, '$1.js$2');
  if (/from\s+['"]\.\.?\/[^'"]+\.ts['"]/.test(plain)) throw new Error(`${name}: an import still names a .ts file.`);
  await writeFile(target + name.replace(/\.ts$/, '.js'), plain);
}
console.log(`Built ${files.length} files into services/api/dist/.`);
