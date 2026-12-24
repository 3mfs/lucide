import fs from 'node:fs/promises';
import path from 'node:path';
import type { BlendedDataset, BlendedIcon } from '../lib/blend.mts';
import type { NormalizedPathCommand, ParsedSvgElement } from '../lib/svgParser.mts';
import { kotlinPropertyName } from '../lib/naming.mts';

function fmtFloat(n: number): string {
  if (Object.is(n, -0)) return '0f';
  const rounded = Number(n.toFixed(4));
  return `${rounded}f`;
}

function fmtCommandLines(cmd: NormalizedPathCommand): string {
  switch (cmd.op) {
    case 'M':
      return `moveTo(${fmtFloat(cmd.x)}, ${fmtFloat(cmd.y)})`;
    case 'L':
      return `lineTo(${fmtFloat(cmd.x)}, ${fmtFloat(cmd.y)})`;
    case 'C':
      return `curveTo(${fmtFloat(cmd.x1)}, ${fmtFloat(cmd.y1)}, ${fmtFloat(cmd.x2)}, ${fmtFloat(cmd.y2)}, ${fmtFloat(cmd.x)}, ${fmtFloat(cmd.y)})`;
    case 'Q':
      return `quadTo(${fmtFloat(cmd.x1)}, ${fmtFloat(cmd.y1)}, ${fmtFloat(cmd.x)}, ${fmtFloat(cmd.y)})`;
    case 'Z':
      return 'close()';
  }
}

function fmtElementBlock(el: ParsedSvgElement): string[] {
  switch (el.type) {
    case 'path': {
      const inner = el.commands.map((c) => `            ${fmtCommandLines(c)}`);
      return ['        lucideStrokePath {', ...inner, '        }'];
    }
    case 'circle': {
      const wrapper = el.filled ? 'lucideFillPath' : 'lucideStrokePath';
      return [
        `        ${wrapper} {`,
        `            lucideCircle(${fmtFloat(el.cx)}, ${fmtFloat(el.cy)}, ${fmtFloat(el.r)})`,
        '        }',
      ];
    }
    case 'ellipse':
      return [
        '        lucideStrokePath {',
        `            lucideEllipse(${fmtFloat(el.cx)}, ${fmtFloat(el.cy)}, ${fmtFloat(el.rx)}, ${fmtFloat(el.ry)})`,
        '        }',
      ];
    case 'line':
      return [
        '        lucideStrokePath {',
        `            lucideLine(${fmtFloat(el.x1)}, ${fmtFloat(el.y1)}, ${fmtFloat(el.x2)}, ${fmtFloat(el.y2)})`,
        '        }',
      ];
    case 'rect':
      return [
        '        lucideStrokePath {',
        `            lucideRect(${fmtFloat(el.x)}, ${fmtFloat(el.y)}, ${fmtFloat(el.width)}, ${fmtFloat(el.height)}, ${fmtFloat(el.rx)}, ${fmtFloat(el.ry)})`,
        '        }',
      ];
    case 'polyline': {
      const pts = el.points.map(([x, y]) => `${fmtFloat(x)}, ${fmtFloat(y)}`).join(', ');
      return ['        lucideStrokePath {', `            lucidePolyline(${pts})`, '        }'];
    }
    case 'polygon': {
      const pts = el.points.map(([x, y]) => `${fmtFloat(x)}, ${fmtFloat(y)}`).join(', ');
      return [
        '        lucideStrokePath {',
        `            lucidePolyline(${pts})`,
        '            close()',
        '        }',
      ];
    }
  }
}

const BUILDER_KT = `package dev.lucideplus.icons

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.PathBuilder
import androidx.compose.ui.graphics.vector.path
import androidx.compose.ui.unit.dp

private const val KAPPA = 0.55228475f

internal inline fun buildLucideIcon(
    name: String,
    block: ImageVector.Builder.() -> Unit,
): ImageVector = ImageVector.Builder(
    name = name,
    defaultWidth = 24.dp,
    defaultHeight = 24.dp,
    viewportWidth = 24f,
    viewportHeight = 24f,
).apply(block).build()

internal inline fun ImageVector.Builder.lucideStrokePath(
    pathBuilder: PathBuilder.() -> Unit,
) = path(
    stroke = SolidColor(Color.Black),
    strokeLineWidth = 2f,
    strokeLineCap = StrokeCap.Round,
    strokeLineJoin = StrokeJoin.Round,
    pathBuilder = pathBuilder,
)

internal inline fun ImageVector.Builder.lucideFillPath(
    pathBuilder: PathBuilder.() -> Unit,
) = path(
    fill = SolidColor(Color.Black),
    pathBuilder = pathBuilder,
)

internal fun PathBuilder.lucideEllipse(cx: Float, cy: Float, rx: Float, ry: Float) {
    val ox = rx * KAPPA
    val oy = ry * KAPPA
    moveTo(cx, cy - ry)
    curveTo(cx + ox, cy - ry, cx + rx, cy - oy, cx + rx, cy)
    curveTo(cx + rx, cy + oy, cx + ox, cy + ry, cx, cy + ry)
    curveTo(cx - ox, cy + ry, cx - rx, cy + oy, cx - rx, cy)
    curveTo(cx - rx, cy - oy, cx - ox, cy - ry, cx, cy - ry)
    close()
}

internal fun PathBuilder.lucideCircle(cx: Float, cy: Float, r: Float) {
    lucideEllipse(cx, cy, r, r)
}

internal fun PathBuilder.lucideLine(x1: Float, y1: Float, x2: Float, y2: Float) {
    moveTo(x1, y1)
    lineTo(x2, y2)
}

internal fun PathBuilder.lucideRect(
    x: Float,
    y: Float,
    width: Float,
    height: Float,
    rx: Float = 0f,
    ry: Float = 0f,
) {
    if (rx <= 0f && ry <= 0f) {
        moveTo(x, y)
        lineTo(x + width, y)
        lineTo(x + width, y + height)
        lineTo(x, y + height)
        close()
        return
    }
    val crx = rx.coerceIn(0f, width / 2f)
    val cry = ry.coerceIn(0f, height / 2f)
    val ox = crx * (1f - KAPPA)
    val oy = cry * (1f - KAPPA)

    moveTo(x + crx, y)
    lineTo(x + width - crx, y)
    curveTo(x + width - ox, y, x + width, y + oy, x + width, y + cry)
    lineTo(x + width, y + height - cry)
    curveTo(x + width, y + height - oy, x + width - ox, y + height, x + width - crx, y + height)
    lineTo(x + crx, y + height)
    curveTo(x + ox, y + height, x, y + height - oy, x, y + height - cry)
    lineTo(x, y + cry)
    curveTo(x, y + oy, x + ox, y, x + crx, y)
    close()
}

internal fun PathBuilder.lucidePolyline(vararg coords: Float) {
    if (coords.size < 2) return
    moveTo(coords[0], coords[1])
    var i = 2
    while (i + 1 < coords.size) {
        lineTo(coords[i], coords[i + 1])
        i += 2
    }
}
`;

const PUBLISH_WORKFLOW_YML = `name: Publish Android Package

on:
  push:
    tags:
      - '*.*.*'
      - 'v*.*.*'
  workflow_dispatch:

permissions:
  contents: read
  packages: write

jobs:
  publish:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7

      - uses: actions/setup-java@v6
        with:
          distribution: temurin
          java-version: '21'

      - uses: gradle/actions/setup-gradle@v6
        with:
          gradle-version: '9.7.1'

      - name: Accept Android SDK licenses and install platform 37.2
        run: |
          SDK_ROOT="\${ANDROID_HOME:-\${ANDROID_SDK_ROOT:-/usr/local/lib/android/sdk}}"
          SDKMANAGER="\$(find "\$SDK_ROOT/cmdline-tools" -name sdkmanager -type f 2>/dev/null | head -n 1 || true)"
          if [ -n "\$SDKMANAGER" ]; then
            yes | "\$SDKMANAGER" --licenses >/dev/null || true
            "\$SDKMANAGER" "platforms;android-37.2" >/dev/null
          else
            echo "sdkmanager not found; relying on preinstalled SDK / Gradle auto-provisioning"
          fi

      - name: Test and publish to GitHub Packages
        env:
          GITHUB_ACTOR: \${{ github.actor }}
          GITHUB_TOKEN: \${{ secrets.GITHUB_TOKEN }}
          GITHUB_REPOSITORY: \${{ github.repository }}
        run: gradle testDebugUnitTest publishReleasePublicationToGitHubPackagesRepository
`;

export async function generateKotlin(dataset: BlendedDataset, targetDir: string): Promise<void> {
  const pkgDir = path.join(targetDir, 'src', 'main', 'kotlin', 'dev', 'lucideplus', 'icons');
  const generatedDir = path.join(pkgDir, 'generated');
  const testDir = path.join(targetDir, 'src', 'test', 'kotlin', 'dev', 'lucideplus', 'icons');
  const workflowsDir = path.join(targetDir, '.github', 'workflows');

  // Remove stale KMP source directories from prior layout
  await fs.rm(path.join(targetDir, 'src', 'commonMain'), { recursive: true, force: true });
  await fs.rm(path.join(targetDir, 'src', 'jvmTest'), { recursive: true, force: true });

  await fs.rm(generatedDir, { recursive: true, force: true });
  await fs.mkdir(generatedDir, { recursive: true });
  await fs.mkdir(testDir, { recursive: true });
  await fs.mkdir(workflowsDir, { recursive: true });

  await fs.writeFile(
    path.join(targetDir, '.gitignore'),
    '.gradle/\nbuild/\n.idea/\n*.iml\nlocal.properties\n.DS_Store\n',
    'utf8',
  );
  await fs.writeFile(path.join(targetDir, 'LICENSE'), dataset.licenseText, 'utf8');

  await fs.writeFile(
    path.join(targetDir, 'settings.gradle.kts'),
    `pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositories {
        google()
        mavenCentral()
    }
}

rootProject.name = "lucide-plus-kotlin"
`,
    'utf8',
  );

  await fs.writeFile(
    path.join(targetDir, 'gradle.properties'),
    `android.useAndroidX=true
kotlin.code.style=official
org.gradle.jvmargs=-Xmx2g
`,
    'utf8',
  );

  await fs.writeFile(
    path.join(targetDir, 'build.gradle.kts'),
    `plugins {
    id("com.android.library") version "9.5.3"
    \`maven-publish\`
}

group = "dev.lucideplus"
version = "${dataset.version}"

android {
    namespace = "dev.lucideplus.icons"
    compileSdk {
        version = release(37) {
            minorApiLevel = 2
        }
    }

    defaultConfig {
        minSdk = 24
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_21
        targetCompatibility = JavaVersion.VERSION_21
    }

    publishing {
        singleVariant("release") {
            withSourcesJar()
        }
    }
}

dependencies {
    api("androidx.compose.ui:ui:1.13.1")
    testImplementation("junit:junit:4.13.2")
}

publishing {
    publications {
        register<MavenPublication>("release") {
            groupId = "dev.lucideplus"
            artifactId = "lucide-plus-kotlin"
            version = project.version.toString()

            afterEvaluate {
                from(components["release"])
            }
        }
    }

    repositories {
        maven {
            name = "GitHubPackages"
            url = uri(
                "https://maven.pkg.github.com/" +
                    (System.getenv("GITHUB_REPOSITORY") ?: "3mfs/lucide-plus-kotlin"),
            )
            credentials {
                username = System.getenv("GITHUB_ACTOR")
                    ?: (findProperty("gpr.user") as String?)
                    ?: ""
                password = System.getenv("GITHUB_TOKEN")
                    ?: (findProperty("gpr.key") as String?)
                    ?: ""
            }
        }
    }
}
`,
    'utf8',
  );

  await fs.writeFile(path.join(workflowsDir, 'publish.yml'), PUBLISH_WORKFLOW_YML, 'utf8');

  await fs.writeFile(
    path.join(targetDir, 'README.md'),
    `# lucide-plus-kotlin (Android Jetpack Compose)

Pure Android library containing the blended **Lucide + Lab** icon set (${dataset.counts.total} icons: ${dataset.counts.core} core, ${dataset.counts.lab} lab) as Jetpack Compose \`ImageVector\` properties.

Generated automatically from \`lucide-plus\` v${dataset.version}.

## Android Studio Setup (GitHub Packages)

1. Add your GitHub credentials once to \`~/.gradle/gradle.properties\` (with a PAT that has \`read:packages\`):

\`\`\`properties
gpr.user=3mfs
gpr.key=ghp_YOUR_READ_PACKAGES_TOKEN
\`\`\`

2. Add the GitHub Packages repository to your app's \`settings.gradle.kts\`:

\`\`\`kotlin
dependencyResolutionManagement {
    repositories {
        google()
        mavenCentral()
        maven {
            url = uri("https://maven.pkg.github.com/3mfs/lucide-plus-kotlin")
            credentials {
                username = providers.gradleProperty("gpr.user").orNull
                    ?: System.getenv("GITHUB_ACTOR")
                password = providers.gradleProperty("gpr.key").orNull
                    ?: System.getenv("GITHUB_TOKEN")
            }
        }
    }
}
\`\`\`

3. Add the dependency in your module's \`build.gradle.kts\`:

\`\`\`kotlin
dependencies {
    implementation("dev.lucideplus:lucide-plus-kotlin:${dataset.version}")
}
\`\`\`

## Usage

\`\`\`kotlin
import androidx.compose.material3.Icon
import dev.lucideplus.icons.LucidePlusIcons
import dev.lucideplus.icons.generated.Activity
import dev.lucideplus.icons.generated.Africa

Icon(imageVector = LucidePlusIcons.Activity, contentDescription = null)
Icon(imageVector = LucidePlusIcons.Africa, contentDescription = null)

// Dynamic lookup by kebab-case name
val icon = LucidePlusIcons.byName("africa")
\`\`\`

## Local Verification

\`\`\`bash
gradle testDebugUnitTest publishReleasePublicationToMavenLocal
\`\`\`
`,
    'utf8',
  );

  await fs.writeFile(path.join(pkgDir, 'LucideIconBuilder.kt'), BUILDER_KT, 'utf8');

  // Shard icons by first letter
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
      'package dev.lucideplus.icons.generated',
      '',
      'import androidx.compose.ui.graphics.vector.ImageVector',
      'import dev.lucideplus.icons.LucidePlusIcons',
      'import dev.lucideplus.icons.buildLucideIcon',
      'import dev.lucideplus.icons.lucideCircle',
      'import dev.lucideplus.icons.lucideEllipse',
      'import dev.lucideplus.icons.lucideFillPath',
      'import dev.lucideplus.icons.lucideLine',
      'import dev.lucideplus.icons.lucidePolyline',
      'import dev.lucideplus.icons.lucideRect',
      'import dev.lucideplus.icons.lucideStrokePath',
      '',
    ];

    for (const icon of list) {
      const prop = kotlinPropertyName(icon.name);
      const backing = `_${prop.charAt(0).toLowerCase()}${prop.slice(1)}`;
      lines.push(`private var ${backing}: ImageVector? = null`);
      lines.push(`val LucidePlusIcons.${prop}: ImageVector`);
      lines.push('    get() {');
      lines.push(`        ${backing}?.let { return it }`);
      lines.push(`        val icon = buildLucideIcon(${JSON.stringify(icon.name)}) {`);
      for (const el of icon.elements) {
        lines.push(...fmtElementBlock(el));
      }
      lines.push('        }');
      lines.push(`        ${backing} = icon`);
      lines.push('        return icon');
      lines.push('    }');
      lines.push('');
    }

    await fs.writeFile(path.join(generatedDir, `Icons${bucket}.kt`), lines.join('\n'), 'utf8');
  }

  // Generate LucidePlusIcons.kt registry (split map builders by shard to stay well under JVM method size limits)
  const regLines: string[] = [
    '// Generated by lucide-plus/plus/sync.mts. Do not edit manually.',
    'package dev.lucideplus.icons',
    '',
    'import androidx.compose.ui.graphics.vector.ImageVector',
  ];
  for (const icon of dataset.icons) {
    regLines.push(`import dev.lucideplus.icons.generated.${kotlinPropertyName(icon.name)}`);
  }
  regLines.push('', 'object LucidePlusIcons {');
  regLines.push(`    const val version: String = ${JSON.stringify(dataset.version)}`);
  regLines.push('');

  const shardEntries = [...shards.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  for (const [bucket, list] of shardEntries) {
    regLines.push(`    private fun shard${bucket}(): Map<String, () -> ImageVector> = mapOf(`);
    for (const icon of list) {
      regLines.push(
        `        ${JSON.stringify(icon.name)} to { ${kotlinPropertyName(icon.name)} },`,
      );
    }
    regLines.push('    )');
    regLines.push('');
  }

  regLines.push('    val all: Map<String, () -> ImageVector> by lazy {');
  regLines.push('        buildMap {');
  for (const [bucket] of shardEntries) {
    regLines.push(`            putAll(shard${bucket}())`);
  }
  regLines.push('        }');
  regLines.push('    }');
  regLines.push('');
  regLines.push('    val names: List<String> by lazy { all.keys.toList() }');
  regLines.push('');
  regLines.push('    fun byName(name: String): ImageVector? = all[name]?.invoke()');
  regLines.push('}', '');

  await fs.writeFile(path.join(pkgDir, 'LucidePlusIcons.kt'), regLines.join('\n'), 'utf8');

  // JUnit 4 unit test
  const testCode = `package dev.lucideplus.icons

import dev.lucideplus.icons.generated.Activity
import dev.lucideplus.icons.generated.Africa
import dev.lucideplus.icons.generated.Repeat
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class LucidePlusIconsTest {
    @Test
    fun iconCountMatches() {
        assertEquals(${dataset.counts.total}, LucidePlusIcons.all.size)
        assertEquals(${dataset.counts.total}, LucidePlusIcons.names.size)
    }

    @Test
    fun coreAndLabIconsAccessible() {
        assertEquals("activity", LucidePlusIcons.Activity.name)
        assertEquals("africa", LucidePlusIcons.Africa.name)
        assertEquals("repeat", LucidePlusIcons.Repeat.name)
        assertNotNull(LucidePlusIcons.byName("africa"))
        assertNull(LucidePlusIcons.byName("definitely-not-an-icon"))
    }

    @Test
    fun everyIconBuildsImageVector() {
        for ((name, factory) in LucidePlusIcons.all) {
            val vector = factory()
            assertEquals(name, vector.name)
            assertTrue(vector.viewportWidth == 24f && vector.viewportHeight == 24f)
        }
    }
}
`;
  await fs.writeFile(path.join(testDir, 'LucidePlusIconsTest.kt'), testCode, 'utf8');
}
