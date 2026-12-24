import fs from 'node:fs/promises';
import path from 'node:path';
import type { BlendedDataset, BlendedIcon } from '../lib/blend.mts';
import type { NormalizedPathCommand, ParsedSvgElement } from '../lib/svgParser.mts';
import { swiftEnumCaseName, swiftPropertyName } from '../lib/naming.mts';

function fmtFloat(n: number): string {
  if (Object.is(n, -0)) return '0';
  return Number.isInteger(n) ? `${n}` : `${Number(n.toFixed(4))}`;
}

function fmtCommand(cmd: NormalizedPathCommand): string {
  switch (cmd.op) {
    case 'M':
      return `.move(x: ${fmtFloat(cmd.x)}, y: ${fmtFloat(cmd.y)})`;
    case 'L':
      return `.line(x: ${fmtFloat(cmd.x)}, y: ${fmtFloat(cmd.y)})`;
    case 'C':
      return `.curve(x1: ${fmtFloat(cmd.x1)}, y1: ${fmtFloat(cmd.y1)}, x2: ${fmtFloat(cmd.x2)}, y2: ${fmtFloat(cmd.y2)}, x: ${fmtFloat(cmd.x)}, y: ${fmtFloat(cmd.y)})`;
    case 'Q':
      return `.quad(x1: ${fmtFloat(cmd.x1)}, y1: ${fmtFloat(cmd.y1)}, x: ${fmtFloat(cmd.x)}, y: ${fmtFloat(cmd.y)})`;
    case 'Z':
      return '.close';
  }
}

function fmtElement(el: ParsedSvgElement): string {
  switch (el.type) {
    case 'path':
      return `.path([${el.commands.map(fmtCommand).join(', ')}])`;
    case 'circle':
      return el.filled
        ? `.circle(cx: ${fmtFloat(el.cx)}, cy: ${fmtFloat(el.cy)}, r: ${fmtFloat(el.r)}, filled: true)`
        : `.circle(cx: ${fmtFloat(el.cx)}, cy: ${fmtFloat(el.cy)}, r: ${fmtFloat(el.r)})`;
    case 'ellipse':
      return `.ellipse(cx: ${fmtFloat(el.cx)}, cy: ${fmtFloat(el.cy)}, rx: ${fmtFloat(el.rx)}, ry: ${fmtFloat(el.ry)})`;
    case 'line':
      return `.line(x1: ${fmtFloat(el.x1)}, y1: ${fmtFloat(el.y1)}, x2: ${fmtFloat(el.x2)}, y2: ${fmtFloat(el.y2)})`;
    case 'rect':
      return `.rect(x: ${fmtFloat(el.x)}, y: ${fmtFloat(el.y)}, width: ${fmtFloat(el.width)}, height: ${fmtFloat(el.height)}, rx: ${fmtFloat(el.rx)}, ry: ${fmtFloat(el.ry)})`;
    case 'polyline': {
      const pts = el.points
        .map(([x, y]) => `LucidePoint(x: ${fmtFloat(x)}, y: ${fmtFloat(y)})`)
        .join(', ');
      return `.polyline([${pts}])`;
    }
    case 'polygon': {
      const pts = el.points
        .map(([x, y]) => `LucidePoint(x: ${fmtFloat(x)}, y: ${fmtFloat(y)})`)
        .join(', ');
      return `.polygon([${pts}])`;
    }
  }
}

function swiftString(value: string): string {
  return JSON.stringify(value);
}

const PACKAGE_SWIFT = `// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "LucidePlus",
    platforms: [
        .iOS(.v15),
        .macOS(.v12),
        .tvOS(.v15),
        .watchOS(.v8),
        .visionOS(.v1),
    ],
    products: [
        .library(name: "LucidePlus", targets: ["LucidePlus"]),
    ],
    targets: [
        .target(name: "LucidePlus"),
        .testTarget(name: "LucidePlusTests", dependencies: ["LucidePlus"]),
    ]
)
`;

const LUCIDE_ICON_SWIFT = `import SwiftUI

public enum LucideIconSource: String, Sendable, Hashable {
    case core
    case lab
}

public struct LucidePoint: Sendable, Hashable {
    public let x: CGFloat
    public let y: CGFloat

    public init(x: CGFloat, y: CGFloat) {
        self.x = x
        self.y = y
    }
}

public enum LucidePathCommand: Sendable, Hashable {
    case move(x: CGFloat, y: CGFloat)
    case line(x: CGFloat, y: CGFloat)
    case curve(x1: CGFloat, y1: CGFloat, x2: CGFloat, y2: CGFloat, x: CGFloat, y: CGFloat)
    case quad(x1: CGFloat, y1: CGFloat, x: CGFloat, y: CGFloat)
    case close
}

public enum LucideElement: Sendable, Hashable {
    case path([LucidePathCommand])
    case circle(cx: CGFloat, cy: CGFloat, r: CGFloat, filled: Bool = false)
    case ellipse(cx: CGFloat, cy: CGFloat, rx: CGFloat, ry: CGFloat)
    case line(x1: CGFloat, y1: CGFloat, x2: CGFloat, y2: CGFloat)
    case rect(x: CGFloat, y: CGFloat, width: CGFloat, height: CGFloat, rx: CGFloat = 0, ry: CGFloat = 0)
    case polyline([LucidePoint])
    case polygon([LucidePoint])
}

public struct LucideIconData: Sendable, Hashable {
    public let name: String
    public let source: LucideIconSource
    public let elements: [LucideElement]

    public init(name: String, source: LucideIconSource, elements: [LucideElement]) {
        self.name = name
        self.source = source
        self.elements = elements
    }
}

public struct LucideIconShape: Shape {
    public let icon: LucideIconData

    public init(_ icon: LucideIconData) {
        self.icon = icon
    }

    public init(_ name: LucideIconName) {
        self.icon = name.data
    }

    public func path(in rect: CGRect) -> Path {
        var path = Path()
        let scale = min(rect.width, rect.height) / 24.0
        let offsetX = rect.minX + (rect.width - 24.0 * scale) / 2.0
        let offsetY = rect.minY + (rect.height - 24.0 * scale) / 2.0

        func pt(_ x: CGFloat, _ y: CGFloat) -> CGPoint {
            CGPoint(x: offsetX + x * scale, y: offsetY + y * scale)
        }

        for element in icon.elements {
            switch element {
            case let .path(commands):
                for command in commands {
                    switch command {
                    case let .move(x, y):
                        path.move(to: pt(x, y))
                    case let .line(x, y):
                        path.addLine(to: pt(x, y))
                    case let .curve(x1, y1, x2, y2, x, y):
                        path.addCurve(to: pt(x, y), control1: pt(x1, y1), control2: pt(x2, y2))
                    case let .quad(x1, y1, x, y):
                        path.addQuadCurve(to: pt(x, y), control: pt(x1, y1))
                    case .close:
                        path.closeSubpath()
                    }
                }
            case let .circle(cx, cy, r, filled):
                guard !filled else { continue }
                let ellipseRect = CGRect(
                    x: offsetX + (cx - r) * scale,
                    y: offsetY + (cy - r) * scale,
                    width: r * 2.0 * scale,
                    height: r * 2.0 * scale
                )
                path.addEllipse(in: ellipseRect)
            case let .ellipse(cx, cy, rx, ry):
                let ellipseRect = CGRect(
                    x: offsetX + (cx - rx) * scale,
                    y: offsetY + (cy - ry) * scale,
                    width: rx * 2.0 * scale,
                    height: ry * 2.0 * scale
                )
                path.addEllipse(in: ellipseRect)
            case let .line(x1, y1, x2, y2):
                path.move(to: pt(x1, y1))
                path.addLine(to: pt(x2, y2))
            case let .rect(x, y, width, height, rx, ry):
                let box = CGRect(
                    x: offsetX + x * scale,
                    y: offsetY + y * scale,
                    width: width * scale,
                    height: height * scale
                )
                if rx > 0 || ry > 0 {
                    path.addRoundedRect(
                        in: box,
                        cornerSize: CGSize(width: rx * scale, height: ry * scale),
                        style: .circular
                    )
                } else {
                    path.addRect(box)
                }
            case let .polyline(points):
                guard let first = points.first else { continue }
                path.move(to: pt(first.x, first.y))
                for point in points.dropFirst() {
                    path.addLine(to: pt(point.x, point.y))
                }
            case let .polygon(points):
                guard let first = points.first else { continue }
                path.move(to: pt(first.x, first.y))
                for point in points.dropFirst() {
                    path.addLine(to: pt(point.x, point.y))
                }
                path.closeSubpath()
            }
        }
        return path
    }
}

public struct LucideFilledShape: Shape {
    public let icon: LucideIconData

    public init(_ icon: LucideIconData) {
        self.icon = icon
    }

    public init(_ name: LucideIconName) {
        self.icon = name.data
    }

    public func path(in rect: CGRect) -> Path {
        var path = Path()
        let scale = min(rect.width, rect.height) / 24.0
        let offsetX = rect.minX + (rect.width - 24.0 * scale) / 2.0
        let offsetY = rect.minY + (rect.height - 24.0 * scale) / 2.0

        for element in icon.elements {
            guard case let .circle(cx, cy, r, filled) = element, filled else { continue }
            let ellipseRect = CGRect(
                x: offsetX + (cx - r) * scale,
                y: offsetY + (cy - r) * scale,
                width: r * 2.0 * scale,
                height: r * 2.0 * scale
            )
            path.addEllipse(in: ellipseRect)
        }
        return path
    }
}

public struct LucideIcon: View {
    public let icon: LucideIconData
    public let size: CGFloat
    public let strokeWidth: CGFloat
    public let absoluteStrokeWidth: Bool
    public let lineCap: CGLineCap
    public let lineJoin: CGLineJoin

    public init(
        _ icon: LucideIconData,
        size: CGFloat = 24,
        strokeWidth: CGFloat = 2,
        absoluteStrokeWidth: Bool = false,
        lineCap: CGLineCap = .round,
        lineJoin: CGLineJoin = .round
    ) {
        self.icon = icon
        self.size = size
        self.strokeWidth = strokeWidth
        self.absoluteStrokeWidth = absoluteStrokeWidth
        self.lineCap = lineCap
        self.lineJoin = lineJoin
    }

    public init(
        _ name: LucideIconName,
        size: CGFloat = 24,
        strokeWidth: CGFloat = 2,
        absoluteStrokeWidth: Bool = false,
        lineCap: CGLineCap = .round,
        lineJoin: CGLineJoin = .round
    ) {
        self.init(
            name.data,
            size: size,
            strokeWidth: strokeWidth,
            absoluteStrokeWidth: absoluteStrokeWidth,
            lineCap: lineCap,
            lineJoin: lineJoin
        )
    }

    private var effectiveStrokeWidth: CGFloat {
        if absoluteStrokeWidth {
            return strokeWidth
        }
        return strokeWidth * (size / 24.0)
    }

    public var body: some View {
        ZStack {
            LucideIconShape(icon)
                .stroke(
                    style: StrokeStyle(
                        lineWidth: effectiveStrokeWidth,
                        lineCap: lineCap,
                        lineJoin: lineJoin
                    )
                )
            LucideFilledShape(icon)
                .fill()
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }
}
`;

export async function generateSwift(dataset: BlendedDataset, targetDir: string): Promise<void> {
  const sourcesDir = path.join(targetDir, 'Sources', 'LucidePlus');
  const generatedDir = path.join(sourcesDir, 'Generated');
  const testsDir = path.join(targetDir, 'Tests', 'LucidePlusTests');

  await fs.rm(generatedDir, { recursive: true, force: true });
  await fs.mkdir(generatedDir, { recursive: true });
  await fs.mkdir(testsDir, { recursive: true });

  await fs.writeFile(
    path.join(targetDir, '.gitignore'),
    '.build/\n.swiftpm/\nPackage.resolved\n.DS_Store\n',
    'utf8',
  );
  await fs.writeFile(path.join(targetDir, 'Package.swift'), PACKAGE_SWIFT, 'utf8');
  await fs.writeFile(path.join(targetDir, 'LICENSE'), dataset.licenseText, 'utf8');
  await fs.writeFile(
    path.join(targetDir, 'README.md'),
    `# LucidePlus (Swift)

Blended **Lucide + Lab** icon library (${dataset.counts.total} icons: ${dataset.counts.core} core, ${dataset.counts.lab} lab) rendered as pure SwiftUI \`Shape\` / \`View\` primitives.

Generated automatically from \`lucide-plus\` v${dataset.version}.

## Installation (SwiftPM)

\`\`\`swift
dependencies: [
    .package(url: "https://github.com/<you>/lucide-plus-swift.git", from: "${dataset.version}")
]
\`\`\`

## Usage

\`\`\`swift
import SwiftUI
import LucidePlus

struct ExampleView: View {
    var body: some View {
        HStack(spacing: 16) {
            LucideIcon(.activity)
                .foregroundStyle(.blue)

            // Lab icons live in the exact same pool
            LucideIcon(.africa, size: 28, strokeWidth: 1.75)

            // Dynamic lookup by kebab-case name
            if let icon = LucideIcons.icon(named: "africa") {
                LucideIcon(icon)
            }

            // Raw Shape access
            LucideIconShape(.activity)
                .stroke(.primary, style: StrokeStyle(lineWidth: 2, lineCap: .round, lineJoin: .round))
                .frame(width: 24, height: 24)
        }
    }
}
\`\`\`
`,
    'utf8',
  );
  await fs.writeFile(path.join(sourcesDir, 'LucideIcon.swift'), LUCIDE_ICON_SWIFT, 'utf8');

  // Shard icons by uppercase first letter
  const shards = new Map<string, BlendedIcon[]>();
  for (const icon of dataset.icons) {
    const ch = icon.name.charAt(0).toUpperCase();
    const bucket = /[A-Z]/.test(ch) ? ch : 'Other';
    const list = shards.get(bucket) ?? [];
    list.push(icon);
    shards.set(bucket, list);
  }

  for (const [bucket, list] of [...shards.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const lines: string[] = [
      '// Generated by lucide-plus/plus/sync.mts. Do not edit manually.',
      '',
      'public extension LucideIconData {',
    ];
    for (const icon of list) {
      const prop = swiftPropertyName(icon.name);
      const els = icon.elements.map(fmtElement).join(', ');
      lines.push(
        `    static let ${prop} = LucideIconData(name: ${swiftString(icon.name)}, source: .${icon.source}, elements: [${els}])`,
      );
    }
    lines.push('}', '');
    await fs.writeFile(
      path.join(generatedDir, `Icons_${bucket}.swift`),
      lines.join('\n'),
      'utf8',
    );
  }

  // Generate LucideIconsRegistry.swift
  const regLines: string[] = [
    '// Generated by lucide-plus/plus/sync.mts. Do not edit manually.',
    '',
    'public enum LucideIconName: String, CaseIterable, Sendable, Hashable {',
  ];
  for (const icon of dataset.icons) {
    const caseName = swiftEnumCaseName(icon.name);
    regLines.push(`    case ${caseName} = ${swiftString(icon.name)}`);
  }
  regLines.push('', '    public var data: LucideIconData {', '        switch self {');
  for (const icon of dataset.icons) {
    const caseName = swiftEnumCaseName(icon.name);
    regLines.push(`        case .${caseName}: return .${caseName}`);
  }
  regLines.push('        }', '    }', '}', '');

  regLines.push('public enum LucideIcons {');
  regLines.push(`    public static let version: String = ${swiftString(dataset.version)}`);
  regLines.push('');
  regLines.push('    public static let all: [LucideIconData] = [');
  for (const icon of dataset.icons) {
    regLines.push(`        .${swiftPropertyName(icon.name)},`);
  }
  regLines.push('    ]');
  regLines.push('');
  regLines.push('    public static let byName: [String: LucideIconData] = Dictionary(');
  regLines.push('        uniqueKeysWithValues: all.map { ($0.name, $0) }');
  regLines.push('    )');
  regLines.push('');
  regLines.push('    public static func icon(named name: String) -> LucideIconData? {');
  regLines.push('        byName[name]');
  regLines.push('    }');
  regLines.push('}', '');

  await fs.writeFile(
    path.join(generatedDir, 'LucideIconsRegistry.swift'),
    regLines.join('\n'),
    'utf8',
  );

  // Tests
  const testCode = `import CoreGraphics
import Testing
@testable import LucidePlus

@Suite("LucidePlus Tests")
struct LucidePlusTests {
    @Test("All blended icons are registered")
    func iconCount() {
        #expect(LucideIcons.all.count == ${dataset.counts.total})
        #expect(LucideIconName.allCases.count == ${dataset.counts.total})
    }

    @Test("Core and lab icons are both accessible")
    func coreAndLabIcons() {
        let activity = LucideIconName.activity.data
        #expect(activity.name == "activity")
        #expect(activity.source == .core)

        let africa = LucideIconName.africa.data
        #expect(africa.name == "africa")
        #expect(africa.source == .lab)

        #expect(LucideIcons.icon(named: "africa") == africa)
    }

    @Test("Keyword-named icons compile and resolve")
    func keywordIcons() {
        #expect(LucideIconName.\`repeat\`.data.name == "repeat")
        #expect(LucideIconName.\`import\`.data.name == "import")
        #expect(LucideIconName.\`type\`.data.name == "type")
        #expect(LucideIconName.\`package\`.data.name == "package")
        #expect(LucideIconName.move.data.name == "move")
    }

    @Test("Every icon builds a valid SwiftUI Path")
    func allPathsBuild() {
        let rect = CGRect(x: 0, y: 0, width: 24, height: 24)
        for icon in LucideIcons.all {
            let strokePath = LucideIconShape(icon).path(in: rect)
            let fillPath = LucideFilledShape(icon).path(in: rect)
            #expect(!strokePath.isEmpty || !fillPath.isEmpty, "Empty icon: \\(icon.name)")
        }
    }
}
`;
  await fs.writeFile(path.join(testsDir, 'LucidePlusTests.swift'), testCode, 'utf8');
}
