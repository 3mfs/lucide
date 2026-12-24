#!/usr/bin/env node
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { blendIcons } from './lib/blend.mts';
import { generateSwift } from './generators/swift.mts';
import { generateRust } from './generators/rust.mts';
import { generateKotlin } from './generators/kotlin.mts';
import { generateGtk } from './generators/gtk.mts';
import { generateSvelte } from './generators/svelte.mts';

type TargetName = 'swift' | 'rust' | 'kotlin' | 'gtk' | 'svelte' | 'archive';

const ALL_TARGETS: TargetName[] = ['swift', 'rust', 'kotlin', 'gtk', 'svelte', 'archive'];

interface CliOptions {
  targets: Set<TargetName>;
  outRoot: string;
  updateRegistry: boolean;
}

function parseArgs(argv: string[], repoRoot: string): CliOptions {
  let targets = new Set<TargetName>(ALL_TARGETS);
  let outRoot = path.resolve(repoRoot, '..');
  let updateRegistry = true;

  for (const arg of argv) {
    if (arg === '--no-registry-update') {
      updateRegistry = false;
    } else if (arg.startsWith('--targets=')) {
      const value = arg.slice('--targets='.length).trim();
      if (value === 'all' || value === '') {
        targets = new Set(ALL_TARGETS);
      } else {
        const parsed = value.split(',').map((t) => t.trim().toLowerCase());
        targets = new Set();
        for (const t of parsed) {
          if (!ALL_TARGETS.includes(t as TargetName)) {
            throw new Error(`Unknown target "${t}". Valid targets: ${ALL_TARGETS.join(', ')}, all`);
          }
          targets.add(t as TargetName);
        }
      }
    } else if (arg.startsWith('--out-root=')) {
      outRoot = path.resolve(process.cwd(), arg.slice('--out-root='.length).trim());
    } else if (arg === '--help' || arg === '-h') {
      console.log(`Usage: node plus/sync.mts [options]

Options:
  --targets=<list>      Comma-separated targets: swift,rust,kotlin,gtk,svelte,archive (default: all)
  --out-root=<dir>      Parent directory for sibling target repos (default: ..)
  --no-registry-update  Compare against icon-registry.json without updating it
  -h, --help            Show this help message
`);
      process.exit(0);
    } else {
      throw new Error(`Unknown argument "${arg}". Use --help for usage.`);
    }
  }

  return { targets, outRoot, updateRegistry };
}

async function run(): Promise<void> {
  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  const repoRoot = path.resolve(scriptDir, '..');
  const options = parseArgs(process.argv.slice(2), repoRoot);

  const start = performance.now();
  console.log(`Blending icons/ + lab/ from ${repoRoot} ...`);

  const dataset = await blendIcons({
    repoRoot,
    updateRegistry: options.updateRegistry,
    createArchive: options.targets.has('archive'),
  });

  const blendMs = (performance.now() - start).toFixed(0);
  console.log(
    `Blended ${dataset.counts.total} icons (${dataset.counts.core} core, ${dataset.counts.lab} lab) for v${dataset.version} in ${blendMs}ms`,
  );

  const { diff } = dataset;
  console.log(
    `Diff: +${diff.added.length} added, -${diff.removed.length} removed, ${diff.promoted.length} promoted, ${diff.demoted.length} demoted, ${diff.modified.length} modified`,
  );

  if (options.targets.has('archive')) {
    console.log(`Archive: plus/dist/lucide-plus-${dataset.version}.zip`);
  }

  const generators: Array<{
    name: TargetName;
    dirName: string;
    fn: (ds: typeof dataset, dir: string) => Promise<void>;
  }> = [
    { name: 'swift', dirName: 'lucide-plus-swift', fn: generateSwift },
    { name: 'rust', dirName: 'lucide-plus-rust', fn: generateRust },
    { name: 'kotlin', dirName: 'lucide-plus-kotlin', fn: generateKotlin },
    { name: 'gtk', dirName: 'lucide-plus-gtk', fn: generateGtk },
    { name: 'svelte', dirName: 'lucide-plus-svelte', fn: generateSvelte },
  ];

  for (const gen of generators) {
    if (!options.targets.has(gen.name)) continue;
    const t0 = performance.now();
    const targetDir = path.join(options.outRoot, gen.dirName);
    await gen.fn(dataset, targetDir);
    const ms = (performance.now() - t0).toFixed(0);
    console.log(`Generated ${gen.name} -> ${targetDir} (${ms}ms)`);
  }

  const totalMs = (performance.now() - start).toFixed(0);
  console.log(`Done in ${totalMs}ms.`);
}

run().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
