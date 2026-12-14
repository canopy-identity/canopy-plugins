# Contributing

## Setup

```bash
npm install
npm run verify
```

`verify` checks formatting, that the plugin's version has a changelog entry, that every TypeScript block in the skills compiles against the published SDK packages pinned in `package.json`, that every mobile SDK version the skills name is the one pinned in `mobile-pins.json`, that every account MCP tool a skill or command names is an operation in Canopy's published API spec, and that the branding skill's CSS reference matches the tokens and classes Canopy publishes. In CI, the account tools are checked against `https://staging.canopy-io.com/openapi/api.json` on a pull request into `development` and a push to it, which Canopy publishes from its own `development` branch, and against `https://canopy-io.com` everywhere else, so a release passes only once production serves the operations it names. Locally, `CANOPY_SPEC_URL` points the check at another spec. The CSS reference is always checked against production.

## The mobile blocks

Every Swift, Kotlin and Dart block in the skills compiles against the released mobile SDK pinned in `mobile-pins.json`. The checks need each platform's toolchain, so `verify` leaves them out; CI runs them on every pull request that changes a skill, the pins, the check or its workflow, on every push to `main` and `development`, and before every release.

```bash
npm run check:skill:swift    # macOS with Xcode: swift build against canopy-ios
npm run check:skill:kotlin   # JDK 17 or later (JAVA_HOME) and the Android SDK (ANDROID_HOME): Gradle against canopy-android
npm run check:skill:dart     # Flutter 3.50.1 on PATH: flutter analyze against canopy_flutter
npm run check:skill:mobile   # all three
```

Each check generates a project into `.skill-snippets-mobile` (git-ignored, kept between runs for its caches), one file per block. Swift builds with warnings as errors in Swift 6 language mode at the SDK's own minimum platforms; Kotlin compiles an Android library with warnings as errors, with the Android Gradle plugin, Kotlin and compileSdk that `canopy-android` builds with, through the Gradle wrapper in `scripts/mobile/android`; Dart analyzes with `flutter_lints` and fails on any issue, an info included. An error points at the markdown line it came from.

## Branches and releases

- Work branches come off `development` and merge back into it by pull request.
- A release is a pull request from `development` into `main`, merged with a merge commit, never a squash.
- Merging to `main` releases the version in `plugins/canopy/.claude-plugin/plugin.json`: the release workflow tags `v<version>` and creates a GitHub release from its `CHANGELOG.md` entry, then asks Canopy to run its skill harness against it.
- Every change to a plugin raises its version (`0.2.1` for wording, `0.3.0` for a new skill or command; the plugin stays below 1.0 until Canopy launches) and adds the matching `## <version>` entry to `CHANGELOG.md`.

## When the SDK releases

When `@canopy-io/node`, `@canopy-io/nestjs` or `@canopy-io/browser` releases a version the skill should use, raise its pin in `package.json` in the same pull request as the skill change, so `check:skill` compiles against it.

When `canopy-ios`, `canopy-android` or `canopy_flutter` releases a version the skill should use, raise its pin in `mobile-pins.json` and every version the references name in the same pull request as the skill change; `check:skill:pins` fails until they agree.
