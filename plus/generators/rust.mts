import fs from 'node:fs/promises';
import path from 'node:path';
import type { BlendedDataset } from '../lib/blend.mts';
import type { ParsedSvgElement } from '../lib/svgParser.mts';
import { rustVariantName } from '../lib/naming.mts';

function fmtFloat(n: number): string {
  if (Object.is(n, -0)) return '0.0';
  const rounded = Number(n.toFixed(4));
  const s = `${rounded}`;
  return s.includes('.') ? s : `${s}.0`;
}

function rustRawString(value: string): string {
  let hashes = '#';
  while (value.includes(`"${hashes}`)) {
    hashes += '#';
  }
  return `r${hashes}"${value}"${hashes}`;
}

function rustString(value: string): string {
  return JSON.stringify(value);
}

function fmtElement(el: ParsedSvgElement): string {
  switch (el.type) {
    case 'path':
      return `SvgElement::Path { d: ${rustString(el.d)} }`;
    case 'circle':
      return `SvgElement::Circle { cx: ${fmtFloat(el.cx)}, cy: ${fmtFloat(el.cy)}, r: ${fmtFloat(el.r)}, filled: ${el.filled} }`;
    case 'ellipse':
      return `SvgElement::Ellipse { cx: ${fmtFloat(el.cx)}, cy: ${fmtFloat(el.cy)}, rx: ${fmtFloat(el.rx)}, ry: ${fmtFloat(el.ry)} }`;
    case 'line':
      return `SvgElement::Line { x1: ${fmtFloat(el.x1)}, y1: ${fmtFloat(el.y1)}, x2: ${fmtFloat(el.x2)}, y2: ${fmtFloat(el.y2)} }`;
    case 'rect':
      return `SvgElement::Rect { x: ${fmtFloat(el.x)}, y: ${fmtFloat(el.y)}, width: ${fmtFloat(el.width)}, height: ${fmtFloat(el.height)}, rx: ${fmtFloat(el.rx)}, ry: ${fmtFloat(el.ry)} }`;
    case 'polyline': {
      const pts = el.points
        .map(([x, y]) => `(${fmtFloat(x)}, ${fmtFloat(y)})`)
        .join(', ');
      return `SvgElement::Polyline { points: &[${pts}] }`;
    }
    case 'polygon': {
      const pts = el.points
        .map(([x, y]) => `(${fmtFloat(x)}, ${fmtFloat(y)})`)
        .join(', ');
      return `SvgElement::Polygon { points: &[${pts}] }`;
    }
  }
}

export async function generateRust(dataset: BlendedDataset, targetDir: string): Promise<void> {
  const srcDir = path.join(targetDir, 'src');
  await fs.mkdir(srcDir, { recursive: true });

  await fs.writeFile(
    path.join(targetDir, '.gitignore'),
    '/target\nCargo.lock\n.DS_Store\n',
    'utf8',
  );
  await fs.writeFile(path.join(targetDir, 'LICENSE'), dataset.licenseText, 'utf8');

  await fs.writeFile(
    path.join(targetDir, 'Cargo.toml'),
    `[package]
name = "lucide-plus"
version = "${dataset.version}"
edition = "2024"
license = "ISC"
description = "Blended Lucide + Lab icon set (${dataset.counts.total} icons) with raw SVGs and parsed primitives."

[lib]
name = "lucide_plus"
path = "src/lib.rs"
`,
    'utf8',
  );

  await fs.writeFile(
    path.join(targetDir, 'README.md'),
    `# lucide-plus (Rust)

Framework-agnostic blended **Lucide + Lab** icon crate (${dataset.counts.total} icons: ${dataset.counts.core} core, ${dataset.counts.lab} lab) with zero runtime dependencies.

Generated automatically from \`lucide-plus\` v${dataset.version}.

## Usage

\`\`\`rust
use lucide_plus::{Icon, IconSource};

let icon = Icon::Africa;
assert_eq!(icon.name(), "africa");
assert_eq!(icon.source(), IconSource::Lab);

// Raw upstream SVG string
let raw_svg: &str = icon.svg();

// Re-rendered SVG with custom size/stroke/color
let custom_svg: String = icon.render_svg(28, 1.75, "currentColor");

// Parsed geometry primitives (for custom renderers, canvas, Iced, etc.)
for element in icon.elements() {
    println!("{element:?}");
}

// Binary-search lookup by kebab-case name
assert_eq!(Icon::from_name("activity"), Some(Icon::Activity));
\`\`\`
`,
    'utf8',
  );

  const libRs = `//! Blended Lucide + Lab icon set with raw SVGs and parsed geometry primitives.

mod generated;

pub use generated::{ALL, Icon, VERSION};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum IconSource {
    Core,
    Lab,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum SvgElement {
    Path {
        d: &'static str,
    },
    Circle {
        cx: f32,
        cy: f32,
        r: f32,
        filled: bool,
    },
    Ellipse {
        cx: f32,
        cy: f32,
        rx: f32,
        ry: f32,
    },
    Line {
        x1: f32,
        y1: f32,
        x2: f32,
        y2: f32,
    },
    Rect {
        x: f32,
        y: f32,
        width: f32,
        height: f32,
        rx: f32,
        ry: f32,
    },
    Polyline {
        points: &'static [(f32, f32)],
    },
    Polygon {
        points: &'static [(f32, f32)],
    },
}

#[derive(Debug, Clone, Copy)]
pub struct IconData {
    pub name: &'static str,
    pub source: IconSource,
    pub svg: &'static str,
    pub elements: &'static [SvgElement],
}

impl Icon {
    pub fn data(self) -> &'static IconData {
        &generated::ICON_DATA[self as usize]
    }

    pub fn name(self) -> &'static str {
        self.data().name
    }

    pub fn source(self) -> IconSource {
        self.data().source
    }

    pub fn svg(self) -> &'static str {
        self.data().svg
    }

    pub fn elements(self) -> &'static [SvgElement] {
        self.data().elements
    }

    pub fn from_name(name: &str) -> Option<Icon> {
        generated::BY_NAME
            .binary_search_by_key(&name, |(n, _)| *n)
            .ok()
            .map(|idx| generated::BY_NAME[idx].1)
    }

    pub fn render_svg(self, size: u32, stroke_width: f32, color: &str) -> String {
        let mut out = format!(
            "<svg xmlns=\\"http://www.w3.org/2000/svg\\" width=\\"{size}\\" height=\\"{size}\\" viewBox=\\"0 0 24 24\\" fill=\\"none\\" stroke=\\"{color}\\" stroke-width=\\"{stroke_width}\\" stroke-linecap=\\"round\\" stroke-linejoin=\\"round\\">"
        );
        for el in self.elements() {
            match *el {
                SvgElement::Path { d } => {
                    out.push_str(&format!("<path d=\\"{d}\\" />"));
                }
                SvgElement::Circle { cx, cy, r, filled } => {
                    if filled {
                        out.push_str(&format!(
                            "<circle cx=\\"{cx}\\" cy=\\"{cy}\\" r=\\"{r}\\" fill=\\"currentColor\\" />"
                        ));
                    } else {
                        out.push_str(&format!("<circle cx=\\"{cx}\\" cy=\\"{cy}\\" r=\\"{r}\\" />"));
                    }
                }
                SvgElement::Ellipse { cx, cy, rx, ry } => {
                    out.push_str(&format!(
                        "<ellipse cx=\\"{cx}\\" cy=\\"{cy}\\" rx=\\"{rx}\\" ry=\\"{ry}\\" />"
                    ));
                }
                SvgElement::Line { x1, y1, x2, y2 } => {
                    out.push_str(&format!(
                        "<line x1=\\"{x1}\\" y1=\\"{y1}\\" x2=\\"{x2}\\" y2=\\"{y2}\\" />"
                    ));
                }
                SvgElement::Rect {
                    x,
                    y,
                    width,
                    height,
                    rx,
                    ry,
                } => {
                    if rx > 0.0 || ry > 0.0 {
                        out.push_str(&format!(
                            "<rect x=\\"{x}\\" y=\\"{y}\\" width=\\"{width}\\" height=\\"{height}\\" rx=\\"{rx}\\" ry=\\"{ry}\\" />"
                        ));
                    } else {
                        out.push_str(&format!(
                            "<rect x=\\"{x}\\" y=\\"{y}\\" width=\\"{width}\\" height=\\"{height}\\" />"
                        ));
                    }
                }
                SvgElement::Polyline { points } => {
                    let pts = points
                        .iter()
                        .map(|(x, y)| format!("{x},{y}"))
                        .collect::<Vec<_>>()
                        .join(" ");
                    out.push_str(&format!("<polyline points=\\"{pts}\\" />"));
                }
                SvgElement::Polygon { points } => {
                    let pts = points
                        .iter()
                        .map(|(x, y)| format!("{x},{y}"))
                        .collect::<Vec<_>>()
                        .join(" ");
                    out.push_str(&format!("<polygon points=\\"{pts}\\" />"));
                }
            }
        }
        out.push_str("</svg>");
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn icon_count_matches() {
        assert_eq!(ALL.len(), ${dataset.counts.total});
    }

    #[test]
    fn core_and_lab_icons_exist() {
        assert_eq!(Icon::Activity.name(), "activity");
        assert_eq!(Icon::Activity.source(), IconSource::Core);

        assert_eq!(Icon::Africa.name(), "africa");
        assert_eq!(Icon::Africa.source(), IconSource::Lab);

        assert_eq!(Icon::Repeat.name(), "repeat");
        assert_eq!(Icon::Type.name(), "type");
    }

    #[test]
    fn from_name_binary_search_works_for_every_icon() {
        for pair in generated::BY_NAME.windows(2) {
            assert!(
                pair[0].0 < pair[1].0,
                "BY_NAME not strictly sorted: {} >= {}",
                pair[0].0,
                pair[1].0
            );
        }
        for &icon in ALL {
            assert_eq!(Icon::from_name(icon.name()), Some(icon));
            assert!(!icon.elements().is_empty(), "empty elements for {}", icon.name());
            assert!(icon.svg().contains("<svg"), "invalid svg for {}", icon.name());
        }
        assert_eq!(Icon::from_name("definitely-not-an-icon"), None);
    }

    #[test]
    fn render_svg_produces_valid_markup() {
        let svg = Icon::Activity.render_svg(32, 1.5, "#ff0000");
        assert!(svg.starts_with("<svg "));
        assert!(svg.contains("width=\\"32\\""));
        assert!(svg.contains("stroke=\\"#ff0000\\""));
        assert!(svg.ends_with("</svg>"));
    }
}
`;
  await fs.writeFile(path.join(srcDir, 'lib.rs'), libRs, 'utf8');

  // Generate src/generated.rs
  // Sort BY_NAME with strict ASCII/UTF-8 byte order to match Rust's str::cmp.
  const byteOrderIcons = [...dataset.icons].sort((a, b) =>
    a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
  );

  const genLines: string[] = [
    '// Generated by lucide-plus/plus/sync.mts. Do not edit manually.',
    '',
    'use crate::{IconData, IconSource, SvgElement};',
    '',
    `pub const VERSION: &str = ${rustString(dataset.version)};`,
    '',
    '#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]',
    'pub enum Icon {',
  ];
  for (const icon of byteOrderIcons) {
    genLines.push(`    ${rustVariantName(icon.name)},`);
  }
  genLines.push('}', '');

  genLines.push('pub const ALL: &[Icon] = &[');
  for (const icon of byteOrderIcons) {
    genLines.push(`    Icon::${rustVariantName(icon.name)},`);
  }
  genLines.push('];', '');

  genLines.push('pub(crate) static ICON_DATA: &[IconData] = &[');
  for (const icon of byteOrderIcons) {
    const srcVariant = icon.source === 'core' ? 'IconSource::Core' : 'IconSource::Lab';
    const els = icon.elements.map(fmtElement).join(', ');
    genLines.push(
      `    IconData { name: ${rustString(icon.name)}, source: ${srcVariant}, svg: ${rustRawString(icon.svg.trim())}, elements: &[${els}] },`,
    );
  }
  genLines.push('];', '');

  genLines.push('pub(crate) static BY_NAME: &[(&str, Icon)] = &[');
  for (const icon of byteOrderIcons) {
    genLines.push(`    (${rustString(icon.name)}, Icon::${rustVariantName(icon.name)}),`);
  }
  genLines.push('];', '');

  await fs.writeFile(path.join(srcDir, 'generated.rs'), genLines.join('\n'), 'utf8');
}
