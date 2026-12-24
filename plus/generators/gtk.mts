import fs from 'node:fs/promises';
import path from 'node:path';
import type { BlendedDataset } from '../lib/blend.mts';

export async function generateGtk(dataset: BlendedDataset, targetDir: string): Promise<void> {
  const themeDir = path.join(targetDir, 'icons', 'hicolor');
  const actionsDir = path.join(themeDir, 'scalable', 'actions');
  const workflowsDir = path.join(targetDir, '.github', 'workflows');

  await fs.rm(actionsDir, { recursive: true, force: true });
  await fs.mkdir(actionsDir, { recursive: true });
  await fs.mkdir(workflowsDir, { recursive: true });

  await fs.writeFile(
    path.join(workflowsDir, 'release.yml'),
    `name: Release GResource Bundle

on:
  push:
    tags:
      - '*.*.*'
      - 'v*.*.*'
  workflow_dispatch:

permissions:
  contents: write

jobs:
  release:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7

      - name: Install glib-compile-resources
        run: sudo apt-get update && sudo apt-get install -y libglib2.0-dev-bin

      - name: Compile GResource bundle
        run: glib-compile-resources --sourcedir=. --target=lucide-plus.gresource lucide-plus.gresource.xml

      - name: Attach GResource to GitHub Release
        env:
          GH_TOKEN: \${{ secrets.GITHUB_TOKEN }}
        run: |
          TAG="\${GITHUB_REF_NAME}"
          if gh release view "$TAG" >/dev/null 2>&1; then
            gh release upload "$TAG" lucide-plus.gresource --clobber
          else
            gh release create "$TAG" lucide-plus.gresource \
              --title "lucide-plus-gtk \${TAG}" \
              --generate-notes
          fi
`,
    'utf8',
  );

  await fs.writeFile(
    path.join(targetDir, '.gitignore'),
    'build/\n*.gresource\n.DS_Store\n',
    'utf8',
  );
  await fs.writeFile(path.join(targetDir, 'LICENSE'), dataset.licenseText, 'utf8');

  await fs.writeFile(
    path.join(themeDir, 'index.theme'),
    `[Icon Theme]
Name=LucidePlus
Comment=Blended Lucide + Lab symbolic icon theme
Directories=scalable/actions

[scalable/actions]
Context=Actions
Size=24
MinSize=8
MaxSize=512
Type=Scalable
`,
    'utf8',
  );

  await Promise.all(
    dataset.icons.map((icon) =>
      fs.writeFile(path.join(actionsDir, `${icon.name}-symbolic.svg`), icon.svg, 'utf8'),
    ),
  );

  const gresourceLines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gresources>',
    '  <gresource prefix="/dev/lucideplus">',
    ...dataset.icons.map(
      (icon) =>
        `    <file preprocess="xml-stripblanks">icons/hicolor/scalable/actions/${icon.name}-symbolic.svg</file>`,
    ),
    '  </gresource>',
    '</gresources>',
    '',
  ];
  await fs.writeFile(
    path.join(targetDir, 'lucide-plus.gresource.xml'),
    gresourceLines.join('\n'),
    'utf8',
  );

  await fs.writeFile(
    path.join(targetDir, 'meson.build'),
    `project('lucide-plus-gtk', version: '${dataset.version}', license: 'ISC')

gnome = import('gnome')

lucide_plus_resources = gnome.compile_resources(
  'lucide-plus',
  'lucide-plus.gresource.xml',
  source_dir: meson.current_source_dir(),
  gresource_bundle: true,
  install: true,
  install_dir: get_option('datadir') / 'lucide-plus',
)

install_subdir(
  'icons/hicolor',
  install_dir: get_option('datadir') / 'icons',
)
`,
    'utf8',
  );

  const manifest = {
    version: dataset.version,
    count: dataset.counts.total,
    icons: dataset.icons.map((icon) => ({
      name: icon.name,
      symbolicName: `${icon.name}-symbolic`,
      source: icon.source,
    })),
  };
  await fs.writeFile(
    path.join(targetDir, 'manifest.json'),
    `${JSON.stringify(manifest, null, 2)}\n`,
    'utf8',
  );

  await fs.writeFile(
    path.join(targetDir, 'README.md'),
    `# lucide-plus-gtk

Freedesktop symbolic icon theme and GResource bundle for the blended **Lucide + Lab** icon set (${dataset.counts.total} icons: ${dataset.counts.core} core, ${dataset.counts.lab} lab).

Generated automatically from \`lucide-plus\` v${dataset.version}.

## Compile GResource

\`\`\`bash
glib-compile-resources --sourcedir=. --target=lucide-plus.gresource lucide-plus.gresource.xml
\`\`\`

## Usage (GTK4)

### Rust (\`gtk4-rs\`)
\`\`\`rust
gtk4::gio::resources_register_include!("lucide-plus.gresource")
    .expect("Failed to register lucide-plus resources");
let display = gtk4::gdk::Display::default().unwrap();
let theme = gtk4::IconTheme::for_display(&display);
theme.add_resource_path("/dev/lucideplus/icons");
let img = gtk4::Image::from_icon_name("africa-symbolic");
\`\`\`

### Python (PyGObject)
\`\`\`python
from gi.repository import Gio, Gtk, Gdk

resource = Gio.Resource.load("lucide-plus.gresource")
Gio.resources_register(resource)
theme = Gtk.IconTheme.get_for_display(Gdk.Display.get_default())
theme.add_resource_path("/dev/lucideplus/icons")
image = Gtk.Image.new_from_icon_name("activity-symbolic")
\`\`\`
`,
    'utf8',
  );
}
