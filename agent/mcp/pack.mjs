import { spawnSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const stage = await mkdtemp(join(tmpdir(),'aviation-mcp-pack-'));
try {
  const destination = resolve(process.argv[2] || process.cwd());
  await mkdir(destination,{recursive:true});
  await mkdir(join(stage,'src'));
  await mkdir(join(stage,'data'));
  for (const file of ['mcp-server.mjs','research.mjs','commercial.mjs']) {
    await copyFile(join(root,'src',file),join(stage,'src',file));
  }
  for (const [from,to] of [
    ['mcp/package.json','package.json'], ['mcp/README.md','README.md'],
    ['mcp/cli.mjs','src/mcp-cli.mjs'], ['../LICENSE','LICENSE'],
    ['../web/public/demo/coverage.json','data/coverage.json'],
    ['../web/public/demo/climate.json','data/climate.json'],
  ]) await copyFile(join(root,from),join(stage,to));
  const npm = process.env.npm_execpath;
  const command = npm ? process.execPath : 'npm';
  const args = [...(npm ? [npm] : []), 'pack', '--offline', '--ignore-scripts', '--pack-destination', destination, stage];
  const packed = spawnSync(command,args,{stdio:'inherit',timeout:30000});
  if (packed.status !== 0) throw Error('npm pack failed', {cause:packed.error});
} finally {
  await rm(stage,{recursive:true,force:true});
}
