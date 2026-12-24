import fs from 'node:fs/promises';
import path from 'node:path';
import type { BlendedDataset } from '../lib/blend.mts';
import { jsComponentName } from '../lib/naming.mts';

const TYPES_TS = `import type { Snippet } from 'svelte';
import type { SVGAttributes } from 'svelte/elements';

export type LucideIconNode = [tag: string, attrs: Record<string, string | number>];

export interface LucideIconData {
  name: string;
  source: 'core' | 'lab';
  node: LucideIconNode[];
}

export interface IconProps extends Omit<SVGAttributes<SVGSVGElement>, 'children'> {
  size?: number | string;
  color?: string;
  strokeWidth?: number | string;
  absoluteStrokeWidth?: boolean;
  iconNode?: LucideIconNode[];
  children?: Snippet;
}
`;

const ICON_SVELTE = `<script lang="ts">
  import type { IconProps } from './types.js';

  let {
    size = 24,
    color = 'currentColor',
    strokeWidth = 2,
    absoluteStrokeWidth = false,
    iconNode = [],
    class: className = '',
    children,
    ...restProps
  }: IconProps = $props();

  const computedStrokeWidth = $derived(
    absoluteStrokeWidth ? (Number(strokeWidth) * 24) / Number(size) : strokeWidth,
  );
  const hasA11y = $derived(
    Boolean(restProps['aria-label'] || restProps['aria-labelledby'] || restProps.role),
  );
</script>

<svg
  xmlns="http://www.w3.org/2000/svg"
  width={size}
  height={size}
  viewBox="0 0 24 24"
  fill="none"
  stroke={color}
  stroke-width={computedStrokeWidth}
  stroke-linecap="round"
  stroke-linejoin="round"
  class={['lucide-plus-icon', className].filter(Boolean).join(' ')}
  aria-hidden={hasA11y ? undefined : true}
  {...restProps}
>
  {#each iconNode as [tag, attrs]}
    <svelte:element this={tag} {...attrs} />
  {/each}
  {@render children?.()}
</svg>
`;

const SVELTE_CONFIG_JS = `/** @type {import('@sveltejs/kit').Config} */
const config = {};

export default config;
`;

const TSCONFIG_JSON = `{
  "compilerOptions": {
    "target": "ESNext",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "strict": true,
    "skipLibCheck": true,
    "isolatedModules": true,
    "verbatimModuleSyntax": true
  },
  "include": ["src/**/*.ts", "src/**/*.svelte"]
}
`;

export async function generateSvelte(dataset: BlendedDataset, targetDir: string): Promise<void> {
  const libDir = path.join(targetDir, 'src', 'lib');
  const iconsDir = path.join(libDir, 'icons');

  await fs.rm(iconsDir, { recursive: true, force: true });
  await fs.mkdir(iconsDir, { recursive: true });

  await fs.writeFile(
    path.join(targetDir, '.gitignore'),
    'node_modules/\ndist/\n.svelte-kit/\n.DS_Store\n',
    'utf8',
  );
  await fs.writeFile(path.join(targetDir, 'LICENSE'), dataset.licenseText, 'utf8');
  await fs.writeFile(path.join(targetDir, 'svelte.config.js'), SVELTE_CONFIG_JS, 'utf8');
  await fs.writeFile(path.join(targetDir, 'tsconfig.json'), TSCONFIG_JSON, 'utf8');

  const packageJson = {
    name: 'lucide-plus-svelte',
    version: dataset.version,
    description: `Blended Lucide + Lab icon components for Svelte 5 (${dataset.counts.total} icons).`,
    type: 'module',
    license: 'ISC',
    svelte: './dist/src/index.js',
    types: './dist/types/index.d.ts',
    exports: {
      '.': {
        types: './dist/types/index.d.ts',
        svelte: './dist/src/index.js',
        default: './dist/src/index.js',
      },
      './icons/*.svelte': {
        types: './dist/types/icons/*.d.svelte.ts',
        svelte: './dist/src/icons/*.svelte',
        default: './dist/src/icons/*.svelte',
      },
      './types': {
        types: './dist/types/types.d.ts',
        default: './dist/src/types.js',
      },
    },
    files: ['dist', 'LICENSE', 'README.md'],
    scripts: {
      build: 'svelte-package -i src/lib -o dist',
      check: 'svelte-check --tsconfig ./tsconfig.json',
      prepare: 'npm run build',
    },
    peerDependencies: {
      svelte: '^5.0.0',
    },
    devDependencies: {
      '@sveltejs/package': '^4.0.1',
      svelte: '^5.63.0',
      'svelte-check': '^4.8.2',
      typescript: '^6.0.3',
    },
  };
  await fs.writeFile(
    path.join(targetDir, 'package.json'),
    `${JSON.stringify(packageJson, null, 2)}\n`,
    'utf8',
  );

  await fs.writeFile(
    path.join(targetDir, 'README.md'),
    `# lucide-plus-svelte

Standalone Svelte 5 package containing the blended **Lucide + Lab** icon set (${dataset.counts.total} icons: ${dataset.counts.core} core, ${dataset.counts.lab} lab).

Generated automatically from \`lucide-plus\` v${dataset.version}.

## Usage

\`\`\`svelte
<script lang="ts">
  import { Activity, Africa } from 'lucide-plus-svelte';
  // Or direct deep imports for faster dev-server startup:
  // import Activity from 'lucide-plus-svelte/icons/activity.svelte';
</script>

<Activity size={24} strokeWidth={2} />
<Africa size={28} color="currentColor" />
\`\`\`

## Verify

\`\`\`bash
npm install
npm run check
npm run build
\`\`\`
`,
    'utf8',
  );

  await fs.writeFile(path.join(libDir, 'types.ts'), TYPES_TS, 'utf8');
  await fs.writeFile(path.join(libDir, 'Icon.svelte'), ICON_SVELTE, 'utf8');

  // Generate per-icon Svelte 5 components
  await Promise.all(
    dataset.icons.map((icon) => {
      const node = icon.rawElements.map((el) => [el.tag, el.attrs]);
      const content = `<script lang="ts">
  import Icon from '../Icon.svelte';
  import type { IconProps, LucideIconNode } from '../types.js';

  const iconNode: LucideIconNode[] = ${JSON.stringify(node)};
  let props: Omit<IconProps, 'iconNode'> = $props();
</script>

<Icon {...props} {iconNode} />
`;
      return fs.writeFile(path.join(iconsDir, `${icon.name}.svelte`), content, 'utf8');
    }),
  );

  // Build src/lib/index.ts with canonical exports + non-colliding aliases
  const exportedNames = new Set<string>(['Icon']);
  const indexLines: string[] = [
    '// Generated by lucide-plus/plus/sync.mts. Do not edit manually.',
    "export { default as Icon } from './Icon.svelte';",
    "export type { IconProps, LucideIconData, LucideIconNode } from './types.js';",
    '',
  ];

  for (const icon of dataset.icons) {
    const compName = jsComponentName(icon.name);
    if (!exportedNames.has(compName)) {
      exportedNames.add(compName);
      indexLines.push(`export { default as ${compName} } from './icons/${icon.name}.svelte';`);
    }
  }

  const aliasLines: string[] = [];
  for (const icon of dataset.icons) {
    for (const alias of icon.aliases) {
      const aliasName = jsComponentName(alias);
      if (aliasName && !exportedNames.has(aliasName)) {
        exportedNames.add(aliasName);
        aliasLines.push(`export { default as ${aliasName} } from './icons/${icon.name}.svelte';`);
      }
    }
  }

  if (aliasLines.length > 0) {
    indexLines.push('', '// Aliases', ...aliasLines);
  }
  indexLines.push('');

  await fs.writeFile(path.join(libDir, 'index.ts'), indexLines.join('\n'), 'utf8');
}
