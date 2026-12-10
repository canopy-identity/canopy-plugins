// Compiles every Swift, Kotlin and Dart block in the plugin's skills against
// the released Canopy mobile SDKs pinned in mobile-pins.json, so the code an
// assistant copies from a skill builds against the SDK a customer installs.
// The mobile counterpart of check-skill-snippets.mjs.
//
//   node scripts/check-skill-mobile.mjs pins    every SDK version the skills name is the pin
//   node scripts/check-skill-mobile.mjs swift   ```swift blocks, `swift build` (macOS, Xcode)
//   node scripts/check-skill-mobile.mjs kotlin  ```kotlin blocks, Gradle (JDK 17+, Android SDK)
//   node scripts/check-skill-mobile.mjs dart    ```dart blocks, `flutter analyze` (Flutter)
//
// Each block is its own source file, so it must be complete: its imports, and
// a declaration for anything it uses but does not define. Swift and Kotlin
// compile with warnings as errors, and Dart analyzes with flutter_lints and
// fails on any issue, an info included: code copied from the skill must be
// clean in a new project, not only compile.
//
// A line that is not source in the block's language (a package dependency, a
// Gradle line, a pubspec entry, a manifest) goes in a `text`, `xml` or `yaml`
// fence, which is not compiled; every SDK version it names must equal the pin.
//
// The projects are generated into .skill-snippets-mobile (git-ignored) and
// kept between runs, so a second run reuses what the toolchains downloaded.

import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const skillsDir = join(root, "plugins/canopy/skills");
const outRoot = join(root, ".skill-snippets-mobile");
const pins = JSON.parse(readFileSync(join(root, "mobile-pins.json"), "utf8"));

const languages = {
  swift: { fence: /^```swift\s*$/, sdk: "canopy-ios", check: checkSwift },
  kotlin: {
    fence: /^```(?:kotlin|kt)\s*$/,
    sdk: "canopy-android",
    check: checkKotlin,
  },
  dart: { fence: /^```dart\s*$/, sdk: "canopy_flutter", check: checkDart },
};

function markdownFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);

    if (statSync(path).isDirectory()) {
      return markdownFiles(path);
    }

    return name.endsWith(".md") ? [path] : [];
  });
}

function blocks(fence) {
  const found = [];

  for (const file of markdownFiles(skillsDir)) {
    const lines = readFileSync(file, "utf8").split("\n");

    for (let i = 0; i < lines.length; i += 1) {
      if (!fence.test(lines[i])) {
        continue;
      }

      const start = i + 1;
      let end = start;

      while (end < lines.length && lines[end] !== "```") {
        end += 1;
      }

      found.push({
        file,
        line: start + 1,
        code: lines.slice(start, end).join("\n"),
      });
      i = end;
    }
  }

  return found;
}

function fail(message) {
  console.error(message);
  process.exit(1);
}

/** `<file>.md:<line>` for line `line` (1-based) of a block's generated file, `offset` lines of preamble first. */
function origin(block, line, offset = 0) {
  return `${relative(root, block.file)}:${block.line + line - 1 - offset}`;
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    encoding: "utf8",
    stdio: "pipe",
    maxBuffer: 64 * 1024 * 1024,
    ...options,
  });

  if (result.error) {
    fail(`could not run ${command}: ${result.error.message}`);
  }

  return {
    ok: result.status === 0,
    output: `${result.stdout ?? ""}${result.stderr ?? ""}`,
  };
}

// The versions ----------------------------------------------------------------

/**
 * Every SDK version the skills name equals the pin, and every install line
 * names it exactly: `exact:` for Swift, a plain version for Gradle and pub.
 */
function checkPins(required) {
  const sdks = [
    { name: "canopy-ios", pin: pins.sdks.ios.version },
    { name: "canopy-android", pin: pins.sdks.android.version },
    { name: "canopy_flutter", pin: pins.sdks.flutter.version },
  ];
  const errors = [];
  const seen = new Set();

  for (const file of markdownFiles(skillsDir)) {
    const lines = readFileSync(file, "utf8").split("\n");

    lines.forEach((text, index) => {
      const where = `${relative(root, file)}:${index + 1}`;
      const mentions = sdks
        .flatMap((sdk) =>
          [...text.matchAll(new RegExp(sdk.name, "g"))].map((match) => ({
            sdk,
            at: match.index,
          })),
        )
        .sort((a, b) => a.at - b.at);

      if (mentions.length === 0) {
        return;
      }

      // A version belongs to the SDK named last before it on the line.
      for (const match of text.matchAll(/\d+\.\d+\.\d+[\w.+-]*/g)) {
        const owner = mentions.filter((m) => m.at < match.index).pop();

        if (!owner) {
          continue;
        }

        seen.add(owner.sdk.name);

        if (match[0] !== owner.sdk.pin) {
          errors.push(
            `${where}: ${owner.sdk.name} ${match[0]} is not the pinned ${owner.sdk.pin} (mobile-pins.json)`,
          );
        }
      }

      const swift = /canopy-ios"\s*,\s*([A-Za-z.]+)\s*[:(]/.exec(text);

      if (swift && swift[1] !== "exact") {
        errors.push(
          `${where}: name canopy-ios with exact: "${pins.sdks.ios.version}", not ${swift[1]}`,
        );
      }

      if (/canopy_flutter:\s*[\^~><]/.test(text)) {
        errors.push(`${where}: name canopy_flutter at an exact version`);
      }

      if (/canopy-android:[[(+]|canopy-android:[^"'\s]*\+/.test(text)) {
        errors.push(`${where}: name canopy-android at an exact version`);
      }
    });
  }

  for (const sdk of sdks) {
    if (required.includes(sdk.name) && !seen.has(sdk.name)) {
      errors.push(`no reference names ${sdk.name} at its version`);
    }
  }

  if (errors.length > 0) {
    fail(errors.join("\n"));
  }

  console.log(
    `confirmed: the skills name canopy-ios ${pins.sdks.ios.version}, canopy-android ${pins.sdks.android.version} and canopy_flutter ${pins.sdks.flutter.version}, exactly`,
  );
}

// Swift -----------------------------------------------------------------------

function checkSwift(found) {
  const dir = join(outRoot, "swift");
  const sources = join(dir, "Sources");
  const names = found.map((_, i) => `Block${String(i).padStart(3, "0")}`);

  rmSync(sources, { recursive: true, force: true });
  mkdirSync(sources, { recursive: true });

  found.forEach((block, i) => {
    mkdirSync(join(sources, names[i]));
    writeFileSync(join(sources, names[i], "Block.swift"), `${block.code}\n`);
  });

  // Both products, Canopy and the forms library CanopyUI, so a block may
  // import either. The SDK's own platforms, so a block is checked at the
  // oldest iOS and macOS an app installing the SDK may run. Swift 6 language
  // mode, the strictest an app can choose.
  writeFileSync(
    join(dir, "Package.swift"),
    `// swift-tools-version: 6.2
// Generated by scripts/check-skill-mobile.mjs from mobile-pins.json.

import PackageDescription

let package = Package(
  name: "SkillSnippets",
  platforms: [.iOS(.v15), .macOS(.v12)],
  dependencies: [
    .package(url: ${JSON.stringify(pins.sdks.ios.package)}, exact: ${JSON.stringify(pins.sdks.ios.version)})
  ],
  targets: [
${names
  .map(
    (name) => `    .target(
      name: "${name}",
      dependencies: [
        .product(name: ${JSON.stringify(pins.sdks.ios.product)}, package: "canopy-ios"),
        .product(name: ${JSON.stringify(pins.sdks.ios.uiProduct)}, package: "canopy-ios"),
      ],
      swiftSettings: [.treatAllWarnings(as: .error)]
    ),`,
  )
  .join("\n")}
  ],
  swiftLanguageModes: [.v6]
)
`,
  );

  const result = run("swift", ["build", "--package-path", dir]);

  if (!result.ok) {
    const mapped = result.output.replace(
      /(?:[^\s:]*\/)?Sources\/(Block\d{3})\/Block\.swift:(\d+):(\d+)/g,
      (match, name, line, column) => {
        const block = found[names.indexOf(name)];

        return block ? `${origin(block, Number(line))}:${column}` : match;
      },
    );

    fail(
      `${mapped.trim()}\n\n${found.length} Swift blocks checked; see errors above.`,
    );
  }

  console.log(
    `confirmed: ${found.length} Swift blocks compile against canopy-ios ${pins.sdks.ios.version}`,
  );
}

// Kotlin ----------------------------------------------------------------------

function javaHome() {
  if (process.env.JAVA_HOME) {
    return process.env.JAVA_HOME;
  }

  // Android Studio's own JDK, where a Mac has one and no other.
  const studio = "/Applications/Android Studio.app/Contents/jbr/Contents/Home";

  if (existsSync(join(studio, "bin/java"))) {
    return studio;
  }

  return undefined;
}

function androidHome() {
  return (
    process.env.ANDROID_HOME ??
    process.env.ANDROID_SDK_ROOT ??
    [
      join(homedir(), "Library/Android/sdk"),
      join(homedir(), "Android/Sdk"),
    ].find((path) => existsSync(path))
  );
}

function checkKotlin(found) {
  const dir = join(outRoot, "kotlin");
  const sources = join(dir, "src/main/kotlin");
  const sdk = androidHome();
  const java = javaHome();
  const versions = pins.android;

  if (!sdk) {
    fail("no Android SDK found: set ANDROID_HOME");
  }

  if (!java) {
    fail("no JDK found: set JAVA_HOME to a JDK 17 or later");
  }

  rmSync(sources, { recursive: true, force: true });
  mkdirSync(sources, { recursive: true });

  const names = found.map((_, i) => `Block${String(i).padStart(3, "0")}`);

  // Each block in its own package, so two blocks may declare the same name.
  found.forEach((block, i) => {
    writeFileSync(
      join(sources, `${names[i]}.kt`),
      `package snippets.block${String(i).padStart(3, "0")}\n\n${block.code}\n`,
    );
  });

  writeFileSync(join(dir, "local.properties"), `sdk.dir=${sdk}\n`);
  writeFileSync(
    join(dir, "gradle.properties"),
    "org.gradle.jvmargs=-Xmx3g -Dfile.encoding=UTF-8\norg.gradle.configuration-cache=true\nandroid.useAndroidX=true\n",
  );
  writeFileSync(
    join(dir, "settings.gradle.kts"),
    `// Generated by scripts/check-skill-mobile.mjs from mobile-pins.json.

pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositoriesMode = RepositoriesMode.FAIL_ON_PROJECT_REPOS

    repositories {
        google()
        mavenCentral()
    }
}

rootProject.name = "skill-snippets"
`,
  );
  // The Android Gradle plugin, Kotlin and compileSdk canopy-android builds
  // with (its gradle/libs.versions.toml), the forms library published beside
  // it at the same version, and Compose for the blocks that render: an
  // Android library, as an app module compiles its Kotlin.
  writeFileSync(
    join(dir, "build.gradle.kts"),
    `// Generated by scripts/check-skill-mobile.mjs from mobile-pins.json.

plugins {
    id("com.android.library") version "${versions.agp}"
    id("org.jetbrains.kotlin.jvm") version "${versions.kotlin}" apply false
    id("org.jetbrains.kotlin.plugin.compose") version "${versions.kotlin}"
}

android {
    namespace = "com.canopyio.skillsnippets"
    compileSdk = ${versions.compileSdk}

    defaultConfig {
        minSdk = ${versions.minSdk}
    }

    buildFeatures {
        compose = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

kotlin {
    compilerOptions {
        allWarningsAsErrors = true
    }
}

dependencies {
    implementation("${pins.sdks.android.artifact}:${pins.sdks.android.version}")
    implementation("${pins.sdks.android.uiArtifact}:${pins.sdks.android.version}")
    implementation("androidx.activity:activity-compose:${versions.activityCompose}")
    implementation("androidx.compose.ui:ui:${versions.composeUi}")
    implementation("androidx.compose.material3:material3:${versions.material3}")
}
`,
  );

  const gradlew = join(root, "scripts/mobile/android/gradlew");

  chmodSync(gradlew, 0o755);

  const result = run(
    gradlew,
    [
      "-p",
      dir,
      "--no-daemon",
      "--quiet",
      "--console=plain",
      "compileDebugKotlin",
    ],
    { env: { ...process.env, JAVA_HOME: java, ANDROID_HOME: sdk } },
  );

  if (!result.ok) {
    const mapped = result.output.replace(
      /(?:file:\/\/)?(?:[^\s:]*\/)?(Block\d{3})\.kt:(\d+):(\d+)/g,
      (match, name, line, column) => {
        const block = found[names.indexOf(name)];

        return block ? `${origin(block, Number(line), 2)}:${column}` : match;
      },
    );

    fail(
      `${mapped.trim()}\n\n${found.length} Kotlin blocks checked; see errors above.`,
    );
  }

  console.log(
    `confirmed: ${found.length} Kotlin blocks compile against ${pins.sdks.android.artifact} ${pins.sdks.android.version}`,
  );
}

// Dart ------------------------------------------------------------------------

function checkDart(found) {
  const dir = join(outRoot, "dart");
  const lib = join(dir, "lib");
  const names = found.map((_, i) => `block_${String(i).padStart(3, "0")}`);

  rmSync(lib, { recursive: true, force: true });
  mkdirSync(lib, { recursive: true });

  found.forEach((block, i) => {
    writeFileSync(join(lib, `${names[i]}.dart`), `${block.code}\n`);
  });

  writeFileSync(
    join(dir, "pubspec.yaml"),
    `# Generated by scripts/check-skill-mobile.mjs from mobile-pins.json.
name: skill_snippets
publish_to: none

environment:
  sdk: ">=3.14.0 <4.0.0"

dependencies:
  ${pins.sdks.flutter.package}: ${pins.sdks.flutter.version}
  flutter:
    sdk: flutter

dev_dependencies:
  flutter_lints: ${pins.flutter.flutterLints}
`,
  );
  // A new Flutter app's analysis: flutter_lints' recommended set.
  writeFileSync(
    join(dir, "analysis_options.yaml"),
    "include: package:flutter_lints/flutter.yaml\n",
  );

  const flutter = process.env.FLUTTER ?? "flutter";
  const get = run(flutter, ["pub", "get"], { cwd: dir });

  if (!get.ok) {
    fail(get.output.trim());
  }

  const result = run(flutter, ["analyze", "--fatal-infos", "--no-pub"], {
    cwd: dir,
  });

  if (!result.ok) {
    const mapped = result.output.replace(
      /lib\/(block_\d{3})\.dart:(\d+):(\d+)/g,
      (match, name, line, column) => {
        const block = found[names.indexOf(name)];

        return block ? `${origin(block, Number(line))}:${column}` : match;
      },
    );

    fail(
      `${mapped.trim()}\n\n${found.length} Dart blocks checked; see errors above.`,
    );
  }

  console.log(
    `confirmed: ${found.length} Dart blocks analyze clean against ${pins.sdks.flutter.package} ${pins.sdks.flutter.version}`,
  );
}

// -----------------------------------------------------------------------------

const which = process.argv[2];

if (which === "pins") {
  checkPins(Object.values(languages).map((language) => language.sdk));
} else if (languages[which]) {
  checkPins([languages[which].sdk]);

  const found = blocks(languages[which].fence);

  if (found.length === 0) {
    fail(`no ${which} blocks found under ${relative(root, skillsDir)}`);
  }

  mkdirSync(outRoot, { recursive: true });
  languages[which].check(found);
} else {
  fail("usage: node scripts/check-skill-mobile.mjs pins|swift|kotlin|dart");
}
