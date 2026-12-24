# `lucide-plus` Hub

Fork-only orchestration layer that leaves upstream Lucide's `icons/` and `lab/` directories untouched in Git, blends them into a single pool, tracks additions/removals/promotions/modifications, builds an archival `.zip`, and generates standalone sibling package repos.

## Cloud-Only GitHub Workflow (Zero Local Maintenance)

Once the sibling repos are pushed to GitHub and `PLUS_SYNC_TOKEN` is added to this fork's repository secrets:

1. Click **Sync fork → Update branch** on GitHub in your `lucide` fork.
2. [sync-plus.yml](../.github/workflows/sync-plus.yml) runs automatically on `ubuntu-latest`:
   - Blends `lab/` + `icons/` and updates `plus/icon-registry.json` & `plus/CHANGELOG-ICONS.md`
   - Uploads `lucide-plus-<version>.zip` to a GitHub Release (`plus-v<version>`)
   - Pushes updated code + semver tag (e.g. `1.96.0`) to each sibling repo:
     - `lucide-plus-swift` → Xcode SwiftPM picks up the new version directly
     - `lucide-plus-kotlin` → `.github/workflows/publish.yml` publishes the Android AAR to GitHub Packages for Android Studio
     - `lucide-plus-rust` → Cargo picks up the new tag via `git = "..."`
     - `lucide-plus-gtk` → `.github/workflows/release.yml` compiles & attaches `lucide-plus.gresource`
     - `lucide-plus-svelte` → installs cleanly from GitHub tag (`prepare` builds `dist/`)

## Local Sync CLI (Optional)

```bash
git fetch upstream && git merge upstream/main
node plus/sync.mts
```

Zero upstream-tracked files are modified by `plus/` or `.github/workflows/sync-plus.yml`, so upstream merges stay conflict-free.

### Options

```bash
# Generate everything (default)
node plus/sync.mts

# Generate specific targets only
node plus/sync.mts --targets=swift,rust,archive

# Preview diff without updating icon-registry.json or CHANGELOG-ICONS.md
node plus/sync.mts --no-registry-update

# Write sibling repos under a different parent directory
node plus/sync.mts --out-root=/path/to/repos
```

Valid targets: `swift`, `rust`, `kotlin`, `gtk`, `svelte`, `archive`.

## Change & Deletion Tracking

- `plus/icon-registry.json` — snapshot of every icon's source (`core` | `lab`) and SVG SHA-256 hash.
- `plus/CHANGELOG-ICONS.md` — running log of added, removed, promoted (`lab → core`), demoted (`core → lab`), and modified icons.
- Any icon removed upstream triggers a prominent console warning during `sync.mts`.

## Generated Targets

- Archive: `plus/dist/lucide-plus-<version>.zip` (`svg/`, `manifest.json`, `LICENSE`, gitignored)
- Blended pool: `plus/dist/blended/` (gitignored)
- `../lucide-plus-swift` — SwiftPM package (pure SwiftUI `Path` / `Shape` for Xcode)
- `../lucide-plus-rust` — Zero-dependency Cargo crate (`Icon` enum + raw SVG + parsed elements)
- `../lucide-plus-kotlin` — Pure Android library (AGP `9.5.3` + Jetpack Compose `ImageVector` + GitHub Packages publishing for Android Studio)
- `../lucide-plus-gtk` — Freedesktop symbolic icon theme + `lucide-plus.gresource.xml` + `meson.build` + release workflow
- `../lucide-plus-svelte` — Standalone Svelte 5 component package

## Verify Each Target

```bash
(cd ../lucide-plus-swift && swift test)
(cd ../lucide-plus-rust && cargo test)
(cd ../lucide-plus-kotlin && gradle testDebugUnitTest publishReleasePublicationToMavenLocal)
(cd ../lucide-plus-gtk && glib-compile-resources --sourcedir=. --target=/tmp/lucide-plus.gresource lucide-plus.gresource.xml && rm -f /tmp/lucide-plus.gresource)
(cd ../lucide-plus-svelte && npm install && npm run check && npm run build)
```
