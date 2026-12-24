import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { parseSvg, type ParsedSvgElement, type RawSvgElement } from './svgParser.mts';

export type IconSource = 'core' | 'lab';

interface RawIconMetadata {
  aliases?: Array<string | { name: string }>;
  tags?: string[];
  categories?: string[];
  contributors?: string[];
  deprecated?: boolean;
  deprecationReason?: string;
}

export interface BlendedIcon {
  name: string;
  source: IconSource;
  hash: string;
  svg: string;
  aliases: string[];
  tags: string[];
  categories: string[];
  contributors: string[];
  deprecated: boolean;
  deprecationReason?: string;
  rawElements: RawSvgElement[];
  elements: ParsedSvgElement[];
}

export interface IconDiff {
  added: { name: string; source: IconSource }[];
  removed: { name: string; previousSource: IconSource }[];
  promoted: string[];
  demoted: string[];
  modified: string[];
}

export interface IconRegistry {
  version: string;
  updatedAt: string;
  counts: { core: number; lab: number; total: number };
  icons: Record<string, { source: IconSource; hash: string }>;
}

export interface BlendedDataset {
  version: string;
  generatedAt: string;
  licenseText: string;
  counts: { core: number; lab: number; total: number };
  diff: IconDiff;
  icons: BlendedIcon[];
}

export interface BlendOptions {
  repoRoot: string;
  updateRegistry?: boolean;
  createArchive?: boolean;
}

const EXTENDS_PREFIX = '$extends:';
const GROUP_PREFIX = '$group:';

function dedupePreserveOrder(values: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const v of values) {
    if (!seen.has(v)) {
      seen.add(v);
      result.push(v);
    }
  }
  return result;
}

function getRepoVersion(repoRoot: string): string {
  try {
    const tag = execFileSync('git', ['describe', '--tags', '--abbrev=0'], {
      cwd: repoRoot,
      encoding: 'utf8',
    }).trim();
    return tag.replace(/^v/, '') || '0.0.0';
  } catch {
    return '0.0.0';
  }
}

async function readGroups(groupsDir: string): Promise<Record<string, string[]>> {
  const groups: Record<string, string[]> = {};
  if (!existsSync(groupsDir)) return groups;
  const entries = await fs.readdir(groupsDir);
  for (const file of entries) {
    if (!file.endsWith('.json')) continue;
    const raw = JSON.parse(await fs.readFile(path.join(groupsDir, file), 'utf8')) as {
      tags?: string[];
    };
    const name = path.basename(file, '.json');
    groups[name] = Array.isArray(raw.tags) ? raw.tags : [];
  }
  return groups;
}

async function readLayer(
  dir: string,
  source: IconSource,
): Promise<Map<string, { svg: string; metadata: RawIconMetadata; source: IconSource }>> {
  const map = new Map<string, { svg: string; metadata: RawIconMetadata; source: IconSource }>();
  const entries = await fs.readdir(dir);
  const svgFiles = entries.filter((f) => f.endsWith('.svg')).sort();

  for (const file of svgFiles) {
    const name = path.basename(file, '.svg');
    const svg = await fs.readFile(path.join(dir, file), 'utf8');
    const jsonPath = path.join(dir, `${name}.json`);
    let metadata: RawIconMetadata = {};
    if (existsSync(jsonPath)) {
      metadata = JSON.parse(await fs.readFile(jsonPath, 'utf8')) as RawIconMetadata;
    }
    map.set(name, { svg, metadata, source });
  }
  return map;
}

function resolveMetadataField(
  iconName: string,
  field: 'tags' | 'categories' | 'contributors',
  rawMetaByIcon: Map<string, RawIconMetadata>,
  groups: Record<string, string[]>,
  cache: Map<string, string[]>,
  stack: Set<string>,
): string[] {
  const cacheKey = `${iconName}::${field}`;
  const cached = cache.get(cacheKey);
  if (cached) return cached;

  if (stack.has(iconName)) {
    throw new Error(`Circular metadata $extends detected involving "${iconName}" (${field})`);
  }
  const meta = rawMetaByIcon.get(iconName);
  if (!meta) {
    throw new Error(`Metadata $extends target "${iconName}" not found (${field})`);
  }

  stack.add(iconName);
  const source = meta[field] ?? [];
  const expanded: string[] = [];

  for (const entry of source) {
    if (entry.startsWith(EXTENDS_PREFIX)) {
      const parentName = entry.slice(EXTENDS_PREFIX.length);
      const parentValues = resolveMetadataField(
        parentName,
        field,
        rawMetaByIcon,
        groups,
        cache,
        stack,
      );
      expanded.push(...parentValues);
    } else if (entry.startsWith(GROUP_PREFIX)) {
      if (field !== 'tags') {
        throw new Error(`$group: marker only allowed in tags, found in "${iconName}.${field}"`);
      }
      const groupName = entry.slice(GROUP_PREFIX.length);
      const groupTags = groups[groupName];
      if (!groupTags) {
        throw new Error(`Unknown metadata group "${groupName}" referenced by "${iconName}"`);
      }
      expanded.push(...groupTags);
    } else {
      expanded.push(entry);
    }
  }

  stack.delete(iconName);
  const resolved = dedupePreserveOrder(expanded);
  cache.set(cacheKey, resolved);
  return resolved;
}

function computeDiff(
  prev: IconRegistry | null,
  currentIcons: BlendedIcon[],
): IconDiff {
  const diff: IconDiff = {
    added: [],
    removed: [],
    promoted: [],
    demoted: [],
    modified: [],
  };

  if (!prev) {
    return diff;
  }

  const currentMap = new Map(currentIcons.map((icon) => [icon.name, icon]));

  for (const icon of currentIcons) {
    const old = prev.icons[icon.name];
    if (!old) {
      diff.added.push({ name: icon.name, source: icon.source });
      continue;
    }
    if (old.source === 'lab' && icon.source === 'core') {
      diff.promoted.push(icon.name);
    } else if (old.source === 'core' && icon.source === 'lab') {
      diff.demoted.push(icon.name);
    }
    if (old.hash !== icon.hash) {
      diff.modified.push(icon.name);
    }
  }

  for (const [name, old] of Object.entries(prev.icons)) {
    if (!currentMap.has(name)) {
      diff.removed.push({ name, previousSource: old.source });
    }
  }

  diff.added.sort((a, b) => a.name.localeCompare(b.name));
  diff.removed.sort((a, b) => a.name.localeCompare(b.name));
  diff.promoted.sort();
  diff.demoted.sort();
  diff.modified.sort();

  return diff;
}

function formatChangelogSection(
  version: string,
  dateIso: string,
  counts: { core: number; lab: number; total: number },
  diff: IconDiff,
  isBaseline: boolean,
): string {
  const date = dateIso.slice(0, 10);
  const lines: string[] = [`## ${version} (${date})`, ''];
  lines.push(`Total: **${counts.total}** icons (${counts.core} core, ${counts.lab} lab)`);
  lines.push('');

  if (isBaseline) {
    lines.push('- Initial blended baseline recorded.');
    lines.push('');
    return lines.join('\n');
  }

  const hasChanges =
    diff.added.length > 0 ||
    diff.removed.length > 0 ||
    diff.promoted.length > 0 ||
    diff.demoted.length > 0 ||
    diff.modified.length > 0;

  if (!hasChanges) {
    return '';
  }

  if (diff.removed.length > 0) {
    lines.push(`### Removed (${diff.removed.length})`);
    for (const r of diff.removed) {
      lines.push(`- \`${r.name}\` (was \`${r.previousSource}\`)`);
    }
    lines.push('');
  }
  if (diff.added.length > 0) {
    lines.push(`### Added (${diff.added.length})`);
    for (const a of diff.added) {
      lines.push(`- \`${a.name}\` (\`${a.source}\`)`);
    }
    lines.push('');
  }
  if (diff.promoted.length > 0) {
    lines.push(`### Promoted lab → core (${diff.promoted.length})`);
    for (const p of diff.promoted) {
      lines.push(`- \`${p}\``);
    }
    lines.push('');
  }
  if (diff.demoted.length > 0) {
    lines.push(`### Demoted core → lab (${diff.demoted.length})`);
    for (const d of diff.demoted) {
      lines.push(`- \`${d}\``);
    }
    lines.push('');
  }
  if (diff.modified.length > 0) {
    lines.push(`### Modified (${diff.modified.length})`);
    for (const m of diff.modified) {
      lines.push(`- \`${m}\``);
    }
    lines.push('');
  }

  return lines.join('\n');
}

export async function blendIcons(options: BlendOptions): Promise<BlendedDataset> {
  const { repoRoot, updateRegistry = true, createArchive = true } = options;
  const plusDir = path.join(repoRoot, 'plus');
  const distDir = path.join(plusDir, 'dist');
  const blendedDir = path.join(distDir, 'blended');
  const svgOutDir = path.join(blendedDir, 'svg');
  const registryPath = path.join(plusDir, 'icon-registry.json');
  const changelogPath = path.join(plusDir, 'CHANGELOG-ICONS.md');

  const version = getRepoVersion(repoRoot);
  const generatedAt = new Date().toISOString();
  const licenseText = await fs.readFile(path.join(repoRoot, 'LICENSE'), 'utf8');
  const groups = await readGroups(path.join(repoRoot, 'groups'));

  const labLayer = await readLayer(path.join(repoRoot, 'lab'), 'lab');
  const coreLayer = await readLayer(path.join(repoRoot, 'icons'), 'core');

  // Blend lab first, then core on top so core always wins during promotions.
  const merged = new Map<
    string,
    { svg: string; metadata: RawIconMetadata; source: IconSource }
  >();
  for (const [name, entry] of labLayer) merged.set(name, entry);
  for (const [name, entry] of coreLayer) merged.set(name, entry);

  const rawMetaByIcon = new Map<string, RawIconMetadata>();
  for (const [name, entry] of merged) {
    rawMetaByIcon.set(name, entry.metadata);
  }

  const metaCache = new Map<string, string[]>();
  const icons: BlendedIcon[] = [];
  let coreCount = 0;
  let labCount = 0;

  const sortedNames = [...merged.keys()].sort((a, b) => a.localeCompare(b));
  for (const name of sortedNames) {
    const entry = merged.get(name)!;
    if (entry.source === 'core') coreCount++;
    else labCount++;

    const hash = createHash('sha256').update(entry.svg).digest('hex');
    const parsed = parseSvg(entry.svg, name);
    const aliases = dedupePreserveOrder(
      (entry.metadata.aliases ?? []).map((a) => (typeof a === 'string' ? a : a.name)),
    ).sort();
    const tags = resolveMetadataField(name, 'tags', rawMetaByIcon, groups, metaCache, new Set());
    const categories = resolveMetadataField(
      name,
      'categories',
      rawMetaByIcon,
      groups,
      metaCache,
      new Set(),
    );
    const contributors = resolveMetadataField(
      name,
      'contributors',
      rawMetaByIcon,
      groups,
      metaCache,
      new Set(),
    );

    icons.push({
      name,
      source: entry.source,
      hash,
      svg: entry.svg,
      aliases,
      tags,
      categories,
      contributors,
      deprecated: Boolean(entry.metadata.deprecated),
      ...(entry.metadata.deprecationReason
        ? { deprecationReason: entry.metadata.deprecationReason }
        : {}),
      rawElements: parsed.rawElements,
      elements: parsed.elements,
    });
  }

  const counts = { core: coreCount, lab: labCount, total: icons.length };

  let prevRegistry: IconRegistry | null = null;
  if (existsSync(registryPath)) {
    prevRegistry = JSON.parse(await fs.readFile(registryPath, 'utf8')) as IconRegistry;
  }

  const diff = computeDiff(prevRegistry, icons);

  if (diff.removed.length > 0) {
    console.warn('');
    console.warn('============================================================');
    console.warn(`WARNING: ${diff.removed.length} icon(s) removed upstream:`);
    for (const r of diff.removed) {
      console.warn(`  - ${r.name} (was ${r.previousSource})`);
    }
    console.warn('============================================================');
    console.warn('');
  }

  if (updateRegistry) {
    const newRegistry: IconRegistry = {
      version,
      updatedAt: generatedAt,
      counts,
      icons: Object.fromEntries(icons.map((i) => [i.name, { source: i.source, hash: i.hash }])),
    };
    await fs.mkdir(plusDir, { recursive: true });
    await fs.writeFile(registryPath, `${JSON.stringify(newRegistry, null, 2)}\n`, 'utf8');

    const section = formatChangelogSection(version, generatedAt, counts, diff, prevRegistry === null);
    if (section) {
      const header = '# Icon Pool Changelog\n\nTracks additions, removals, promotions, and modifications across blended `icons/` + `lab/`.\n\n';
      if (existsSync(changelogPath)) {
        const existing = await fs.readFile(changelogPath, 'utf8');
        const bodyStart = existing.indexOf('## ');
        const existingBody = bodyStart >= 0 ? existing.slice(bodyStart) : '';
        await fs.writeFile(changelogPath, `${header}${section}${existingBody}`, 'utf8');
      } else {
        await fs.writeFile(changelogPath, `${header}${section}`, 'utf8');
      }
    }
  }

  // Write blended pool to plus/dist/blended/
  await fs.rm(blendedDir, { recursive: true, force: true });
  await fs.mkdir(svgOutDir, { recursive: true });

  await Promise.all(
    icons.map((icon) => fs.writeFile(path.join(svgOutDir, `${icon.name}.svg`), icon.svg, 'utf8')),
  );

  const manifest = {
    version,
    generatedAt,
    counts,
    diff,
    icons: icons.map((icon) => ({
      name: icon.name,
      source: icon.source,
      hash: icon.hash,
      aliases: icon.aliases,
      tags: icon.tags,
      categories: icon.categories,
      deprecated: icon.deprecated,
      ...(icon.deprecationReason ? { deprecationReason: icon.deprecationReason } : {}),
      elements: icon.elements,
    })),
  };

  await fs.writeFile(
    path.join(blendedDir, 'manifest.json'),
    `${JSON.stringify(manifest, null, 2)}\n`,
    'utf8',
  );
  await fs.writeFile(path.join(blendedDir, 'LICENSE'), licenseText, 'utf8');

  if (createArchive) {
    const zipPath = path.join(distDir, `lucide-plus-${version}.zip`);
    await fs.rm(zipPath, { force: true });
    execFileSync('/usr/bin/zip', ['-rq', zipPath, 'svg', 'manifest.json', 'LICENSE'], {
      cwd: blendedDir,
    });
  }

  return {
    version,
    generatedAt,
    licenseText,
    counts,
    diff,
    icons,
  };
}
