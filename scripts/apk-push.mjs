#!/usr/bin/env node
/**
 * Build E-Shopy Rider web bundle, sync Capacitor Android, assemble & sign the
 * release APK, and upload it to Cloudflare R2 (`android-releases/E-Shopy-Rider.apk`).
 *
 * Usage:
 *   npm run apk-push
 *   npm run apk-push -- --dry-run
 *   npm run apk-push -- --skip-build
 *   npm run apk-push -- --local
 *   npm run apk-push -- --target android-releases/E-Shopy-Rider.apk
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const APP_CONFIGS = {
  delivery: {
    label: 'E-Shopy Rider',
    appDir: path.join(REPO_ROOT, 'apps', 'delivery'),
    defaultTarget: 'android-releases/E-Shopy-Rider.apk',
  },
  web: {
    label: 'E-Shopy',
    appDir: path.join(REPO_ROOT, 'apps', 'web'),
    defaultTarget: 'android-releases/Eshopy.apk',
  },
};
const APK_MIME_TYPE = 'application/vnd.android.package-archive';

/**
 * Parse CLI flags supported by apk-push.
 * @param {string[]} argv
 */
function parseArgs(argv) {
  const options = {
    app: 'delivery',
    dryRun: false,
    skipBuild: false,
    useLocal: false,
    otaOnly: false,
    target: '',
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dry-run') {
      options.dryRun = true;
    } else if (arg === '--skip-build') {
      options.skipBuild = true;
    } else if (arg === '--local') {
      options.useLocal = true;
    } else if (arg === '--remote') {
      options.useLocal = false;
    } else if (arg === '--ota-only') {
      options.otaOnly = true;
    } else if (arg === '--app') {
      const value = argv[i + 1];
      if (!value || !(value in APP_CONFIGS)) {
        throw new Error(`Invalid --app value "${value ?? ''}" (expected: delivery | web)`);
      }
      options.app = value;
      i += 1;
    } else if (arg.startsWith('--app=')) {
      const value = arg.slice('--app='.length);
      if (!(value in APP_CONFIGS)) {
        throw new Error(`Invalid --app value "${value}" (expected: delivery | web)`);
      }
      options.app = value;
    } else if (arg === '--target') {
      const value = argv[i + 1];
      if (!value || value.startsWith('-')) {
        throw new Error('Missing value for --target (expected <bucket>/<key>)');
      }
      options.target = value;
      i += 1;
    } else if (arg.startsWith('--target=')) {
      const value = arg.slice('--target='.length);
      if (!value) {
        throw new Error('Missing value for --target=<bucket>/<key>');
      }
      options.target = value;
    } else if (arg === '--help' || arg === '-h') {
      printUsage();
      process.exit(0);
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  if (!options.target) {
    options.target = APP_CONFIGS[options.app].defaultTarget;
  }
  return options;
}

function printUsage() {
  console.log(`Usage: npm run apk-push [-- options]

Options:
  --app <delivery|web>   Target app to build & upload (default: delivery)
  --ota-only             For web: build & upload silent OTA web bundle zip instead of APK
  --dry-run              Show resolved paths and commands without building or uploading
  --skip-build           Skip Vite build, Capacitor sync, and Gradle build; upload existing APK
  --local                Upload to Wrangler local R2 simulator instead of remote Cloudflare R2
  --target <bucket/key>  R2 destination path (default depends on --app)
  -h, --help             Show this help message`);
}

/**
 * Quote an argument safely for Windows cmd.exe when shell execution is required.
 * @param {string} arg
 */
function quoteWinArg(arg) {
  if (/^[a-zA-Z0-9_./:=+-]+$/.test(arg)) {
    return arg;
  }
  return `"${arg.replace(/"/g, '\\"')}"`;
}

/**
 * Execute a subprocess synchronously with inherited stdio.
 * @param {string} stepLabel
 * @param {string} command
 * @param {string[]} args
 * @param {{ cwd: string; env?: NodeJS.ProcessEnv; dryRun?: boolean; forceDirect?: boolean }} opts
 */
function runStep(stepLabel, command, args, opts) {
  console.log(`\n=== ${stepLabel} ===`);
  const display = [command, ...args].map(quoteWinArg).join(' ');
  console.log(`> ${display}`);

  if (opts.dryRun) {
    return;
  }

  const isWin = process.platform === 'win32';
  const useShell = isWin && !opts.forceDirect;
  const result = useShell
    ? spawnSync([quoteWinArg(command), ...args.map(quoteWinArg)].join(' '), [], {
        cwd: opts.cwd,
        env: opts.env ?? process.env,
        stdio: 'inherit',
        shell: true,
      })
    : spawnSync(command, args, {
        cwd: opts.cwd,
        env: opts.env ?? process.env,
        stdio: 'inherit',
        shell: false,
      });

  if (result.error) {
    throw new Error(`${stepLabel} failed to start: ${result.error.message}`);
  }
  if (result.status !== 0) {
    throw new Error(`${stepLabel} failed with exit code ${result.status ?? 1}`);
  }
}

/**
 * Ensure NODE_OPTIONS includes a generous heap limit for Vite/TypeScript builds.
 * @param {string | undefined} existing
 */
function ensureMaxOldSpaceSize(existing) {
  const current = (existing || '').trim();
  if (current.includes('--max-old-space-size')) {
    return current;
  }
  return current ? `${current} --max-old-space-size=4096` : '--max-old-space-size=4096';
}

function directoryExists(dirPath) {
  try {
    return Boolean(dirPath) && fs.statSync(dirPath).isDirectory();
  } catch {
    return false;
  }
}

function fileAccessible(filePath) {
  try {
    fs.accessSync(filePath, fs.constants.R_OK);
    return true;
  } catch {
    return false;
  }
}

function resolveJavaHome() {
  if (directoryExists(process.env.JAVA_HOME)) {
    return process.env.JAVA_HOME;
  }
  if (process.platform === 'win32') {
    const preferred = 'C:\\Program Files\\Java\\jdk-21.0.12';
    if (directoryExists(preferred)) {
      return preferred;
    }
    const javaRoot = 'C:\\Program Files\\Java';
    if (directoryExists(javaRoot)) {
      const jdks = fs
        .readdirSync(javaRoot)
        .filter((name) => name.toLowerCase().startsWith('jdk'))
        .sort()
        .reverse();
      if (jdks.length > 0) {
        return path.join(javaRoot, jdks[0]);
      }
    }
  }
  return process.env.JAVA_HOME || '';
}

function resolveAndroidHome(androidDir) {
  for (const candidate of [process.env.ANDROID_HOME, process.env.ANDROID_SDK_ROOT]) {
    if (directoryExists(candidate)) {
      return candidate;
    }
  }

  const localPropsPath = path.join(androidDir, 'local.properties');
  if (fileAccessible(localPropsPath)) {
    const content = fs.readFileSync(localPropsPath, 'utf8');
    const match = content.match(/^sdk\.dir=(.+)$/m);
    if (match) {
      const rawDir = match[1].trim().replace(/\\\\/g, '\\').replace(/\\:/g, ':');
      if (directoryExists(rawDir)) {
        return rawDir;
      }
    }
  }

  if (process.platform === 'win32' && process.env.LOCALAPPDATA) {
    const winDefault = path.join(process.env.LOCALAPPDATA, 'Android', 'Sdk');
    if (directoryExists(winDefault)) {
      return winDefault;
    }
  }

  return '';
}

function compareSemverDesc(a, b) {
  const partsA = a.split('.').map((n) => Number.parseInt(n, 10) || 0);
  const partsB = b.split('.').map((n) => Number.parseInt(n, 10) || 0);
  const len = Math.max(partsA.length, partsB.length);
  for (let i = 0; i < len; i += 1) {
    const diff = (partsB[i] || 0) - (partsA[i] || 0);
    if (diff !== 0) return diff;
  }
  return b.localeCompare(a);
}

function resolveLatestBuildTools(androidHome) {
  if (!androidHome) return null;
  const buildToolsRoot = path.join(androidHome, 'build-tools');
  if (!directoryExists(buildToolsRoot)) return null;

  const versions = fs
    .readdirSync(buildToolsRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort(compareSemverDesc);

  const zipalignName = process.platform === 'win32' ? 'zipalign.exe' : 'zipalign';
  const apksignerName = process.platform === 'win32' ? 'apksigner.bat' : 'apksigner';

  for (const version of versions) {
    const dir = path.join(buildToolsRoot, version);
    const zipalign = path.join(dir, zipalignName);
    const apksigner = path.join(dir, apksignerName);
    if (fs.existsSync(zipalign) && fs.existsSync(apksigner)) {
      return { version, dir, zipalign, apksigner };
    }
  }
  return null;
}

function parseGradleVersion(androidDir) {
  const gradlePath = path.join(androidDir, 'app', 'build.gradle');
  if (!fileAccessible(gradlePath)) return null;
  const text = fs.readFileSync(gradlePath, 'utf8');
  const versionName = text.match(/versionName\s+"([^"]+)"/)?.[1];
  const versionCode = text.match(/versionCode\s+(\d+)/)?.[1];
  return versionName && versionCode ? { versionName, versionCode } : null;
}

function commandExists(cmd) {
  const checker = process.platform === 'win32' ? 'where' : 'which';
  const res = spawnSync(checker, [cmd], { stdio: 'ignore', shell: false });
  return res.status === 0;
}

function resolveWrangler() {
  if (commandExists('wrangler')) {
    return { command: 'wrangler', baseArgs: [] };
  }
  return { command: 'npx', baseArgs: ['--yes', 'wrangler'] };
}

function cleanStaleReleaseApks(releaseDir, dryRun) {
  const staleFiles = [
    'app-release.apk',
    'app-release-aligned.apk',
    'app-release-signed.apk',
    'app-release-unsigned.apk',
  ];
  if (dryRun) return;
  for (const name of staleFiles) {
    const filePath = path.join(releaseDir, name);
    if (fs.existsSync(filePath)) {
      fs.rmSync(filePath, { force: true });
    }
  }
}

function signUnsignedApk(unsignedApk, finalApk, releaseDir, androidDir, androidHome, dryRun) {
  const buildTools = resolveLatestBuildTools(androidHome);
  if (!buildTools) {
    throw new Error(
      `Android build-tools (zipalign & apksigner) not found under ${androidHome || '<unset ANDROID_HOME>'}`
    );
  }

  const alignedApk = path.join(releaseDir, 'app-release-aligned.apk');
  const debugKeystore = path.join(os.homedir(), '.android', 'debug.keystore');
  if (!dryRun && !fileAccessible(debugKeystore)) {
    throw new Error(
      `Signing keystore not found or unreadable at ${debugKeystore}. Configure ${path.join(androidDir, 'keystore.properties')} or create the debug keystore.`
    );
  }

  runStep(
    `Align APK (build-tools ${buildTools.version})`,
    buildTools.zipalign,
    ['-f', '-p', '4', unsignedApk, alignedApk],
    { cwd: REPO_ROOT, dryRun, forceDirect: process.platform === 'win32' }
  );

  runStep(
    'Sign Release APK',
    buildTools.apksigner,
    [
      'sign',
      '--ks',
      debugKeystore,
      '--ks-key-alias',
      'androiddebugkey',
      '--ks-pass',
      'pass:android',
      '--key-pass',
      'pass:android',
      '--out',
      finalApk,
      alignedApk,
    ],
    { cwd: REPO_ROOT, dryRun }
  );
}

function buildAndSyncApk(appCfg, dryRun) {
  const appDir = appCfg.appDir;
  const androidDir = path.join(appDir, 'android');
  const releaseDir = path.join(androidDir, 'app', 'build', 'outputs', 'apk', 'release');
  const buildEnv = {
    ...process.env,
    NODE_OPTIONS: ensureMaxOldSpaceSize(process.env.NODE_OPTIONS),
  };

  runStep(`Step 1/5: Vite Web Build (${path.relative(REPO_ROOT, appDir)})`, 'pnpm', ['run', 'build'], {
    cwd: appDir,
    env: buildEnv,
    dryRun,
  });

  const capBin = path.join(
    appDir,
    'node_modules',
    '.bin',
    process.platform === 'win32' ? 'cap.cmd' : 'cap'
  );
  const capCommand = fs.existsSync(capBin) ? capBin : 'npx';
  const capArgs = fs.existsSync(capBin) ? ['sync', 'android'] : ['cap', 'sync', 'android'];

  runStep('Step 2/5: Capacitor Sync (android)', capCommand, capArgs, {
    cwd: appDir,
    env: buildEnv,
    dryRun,
  });

  const javaHome = resolveJavaHome();
  const androidHome = resolveAndroidHome(androidDir);
  if (!androidHome) {
    throw new Error(`Could not locate Android SDK. Set ANDROID_HOME or configure ${path.join(androidDir, 'local.properties')}.`);
  }

  const gradleEnv = {
    ...process.env,
    ...(javaHome ? { JAVA_HOME: javaHome } : {}),
    ANDROID_HOME: androidHome,
    ANDROID_SDK_ROOT: androidHome,
  };
  const gradlew = path.join(
    androidDir,
    process.platform === 'win32' ? 'gradlew.bat' : 'gradlew'
  );

  cleanStaleReleaseApks(releaseDir, dryRun);

  runStep('Step 3/5: Gradle assembleRelease', gradlew, ['assembleRelease'], {
    cwd: androidDir,
    env: gradleEnv,
    dryRun,
  });

  const finalApk = path.join(releaseDir, 'app-release.apk');
  const signedApk = path.join(releaseDir, 'app-release-signed.apk');
  const unsignedApk = path.join(releaseDir, 'app-release-unsigned.apk');
  const hasKeystoreProps = fs.existsSync(path.join(androidDir, 'keystore.properties'));

  if (dryRun) {
    if (hasKeystoreProps) {
      console.log(`\n=== Step 4/5: Signing ===\n> Gradle signingConfig active (keystore.properties) -> ${finalApk}`);
    } else {
      signUnsignedApk(unsignedApk, finalApk, releaseDir, androidDir, androidHome, true);
    }
    return finalApk;
  }

  if (fs.existsSync(finalApk)) {
    return finalApk;
  }
  if (fs.existsSync(signedApk)) {
    fs.copyFileSync(signedApk, finalApk);
    return finalApk;
  }
  if (fs.existsSync(unsignedApk)) {
    if (hasKeystoreProps) {
      throw new Error(
        `${path.join(androidDir, 'keystore.properties')} exists, but Gradle produced an unsigned APK (${unsignedApk}). Check signingConfig in build.gradle.`
      );
    }
    console.log('\n=== Step 4/5: Zipalign & Sign Release APK ===');
    signUnsignedApk(unsignedApk, finalApk, releaseDir, androidDir, androidHome, false);
    if (!fs.existsSync(finalApk)) {
      throw new Error(`Expected signed APK at ${finalApk}, but it was not created.`);
    }
    return finalApk;
  }

  throw new Error(`No release APK found in ${releaseDir} after Gradle assembleRelease.`);
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  const appCfg = APP_CONFIGS[options.app];
  const androidDir = path.join(appCfg.appDir, 'android');
  const releaseDir = path.join(androidDir, 'app', 'build', 'outputs', 'apk', 'release');
  const versionInfo = parseGradleVersion(androidDir);
  const versionLabel = versionInfo
    ? `v${versionInfo.versionName} (versionCode ${versionInfo.versionCode})`
    : 'unknown version';

  console.log(`${appCfg.label} ${options.otaOnly ? 'OTA Push' : 'APK Push'} — ${versionLabel}`);

  const wrangler = resolveWrangler();
  const r2ModeFlag = options.useLocal ? '--local' : '--remote';

  if (options.otaOnly) {
    if (options.app !== 'web') {
      throw new Error('--ota-only is currently supported for --app web only.');
    }
    const pnpmCmd = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm';
    if (!options.skipBuild) {
      runStep('Step 1/4: Build Storefront Web Bundle (Vite)', pnpmCmd, ['run', 'build'], {
        cwd: appCfg.appDir,
        env: { NODE_OPTIONS: '--max-old-space-size=4096' },
        dryRun: options.dryRun,
      });
    }
    const distDir = path.join(appCfg.appDir, 'dist');
    if (!options.dryRun && !fs.existsSync(path.join(distDir, 'index.html'))) {
      throw new Error(`Missing built storefront bundle at ${distDir}`);
    }

    const webBuild = Math.floor(Date.now() / 1000);
    const zipFilename = `Eshopy-ota-${webBuild}.zip`;
    const zipPath = path.join(os.tmpdir(), zipFilename);
    const r2ZipTarget = `android-releases/${zipFilename}`;
    const webVersion = versionInfo ? `${versionInfo.versionName}+${webBuild}` : `ota-${webBuild}`;
    const minNativeVersionCode = versionInfo ? Number.parseInt(versionInfo.versionCode, 10) || 1 : 1;

    if (!options.dryRun && fs.existsSync(zipPath)) {
      fs.unlinkSync(zipPath);
    }

    if (process.platform === 'win32') {
      runStep(
        'Step 2/4: Package Silent OTA Bundle Zip',
        'powershell.exe',
        ['-NoProfile', '-Command', `Compress-Archive -Path '${distDir}\\*' -DestinationPath '${zipPath}' -Force`],
        { cwd: REPO_ROOT, dryRun: options.dryRun },
      );
    } else {
      runStep('Step 2/4: Package Silent OTA Bundle Zip', 'zip', ['-r', '-q', zipPath, '.'], {
        cwd: distDir,
        dryRun: options.dryRun,
      });
    }

    runStep(
      `Step 3/4: Upload OTA Bundle to R2 (${r2ZipTarget})`,
      wrangler.command,
      [...wrangler.baseArgs, 'r2', 'object', 'put', r2ZipTarget, '--file', zipPath, r2ModeFlag, '--content-type', 'application/zip'],
      { cwd: REPO_ROOT, dryRun: options.dryRun },
    );

    const manifestTarget = 'android-releases/Eshopy-release.json';
    const manifestPath = path.join(os.tmpdir(), 'Eshopy-release.json');
    const manifestPayload = {
      appId: 'biz.eshopy.app',
      versionName: versionInfo?.versionName || '1.0',
      versionCode: minNativeVersionCode,
      apkUrl: 'https://pub-2672d8e5cfda4a9193da020fa13dc9ac.r2.dev/Eshopy.apk',
      webBuild,
      webVersion,
      minNativeVersionCode,
      webBundleUrl: `https://pub-2672d8e5cfda4a9193da020fa13dc9ac.r2.dev/${zipFilename}`,
      updatedAt: new Date().toISOString(),
    };
    if (!options.dryRun) {
      fs.writeFileSync(manifestPath, JSON.stringify(manifestPayload, null, 2), 'utf8');
    }
    runStep(
      `Step 4/4: Update Release Manifest (${manifestTarget})`,
      wrangler.command,
      [...wrangler.baseArgs, 'r2', 'object', 'put', manifestTarget, '--file', manifestPath, r2ModeFlag, '--content-type', 'application/json'],
      { cwd: REPO_ROOT, dryRun: options.dryRun },
    );

    console.log(options.dryRun ? '\nDry run complete.' : `\nDone! Uploaded silent OTA build #${webBuild} (${webVersion}) to R2.`);
    return;
  }

  let apkPath = path.join(releaseDir, 'app-release.apk');
  if (options.skipBuild) {
    if (!options.dryRun && !fs.existsSync(apkPath)) {
      throw new Error(`--skip-build passed, but ${apkPath} does not exist.`);
    }
    console.log(`Skipping build/sync; using existing APK: ${apkPath}`);
  } else {
    apkPath = buildAndSyncApk(appCfg, options.dryRun);
  }

  if (!options.dryRun) {
    const sizeMb = (fs.statSync(apkPath).size / (1024 * 1024)).toFixed(2);
    console.log(`APK ready: ${apkPath} (${sizeMb} MB)`);
  }

  const r2Args = [
    ...wrangler.baseArgs,
    'r2',
    'object',
    'put',
    options.target,
    '--file',
    apkPath,
    r2ModeFlag,
    '--content-type',
    APK_MIME_TYPE,
  ];

  runStep(`Step 5/5: Upload APK to Cloudflare R2 (${options.target})`, wrangler.command, r2Args, {
    cwd: REPO_ROOT,
    dryRun: options.dryRun,
  });

  if (options.app === 'web' && versionInfo) {
    const manifestTarget = 'android-releases/Eshopy-release.json';
    const manifestPath = path.join(os.tmpdir(), 'Eshopy-release.json');
    const manifestPayload = {
      appId: 'biz.eshopy.app',
      versionName: versionInfo.versionName,
      versionCode: Number.parseInt(versionInfo.versionCode, 10) || 1,
      apkUrl: 'https://pub-2672d8e5cfda4a9193da020fa13dc9ac.r2.dev/Eshopy.apk',
      webBuild: 0,
      webVersion: '',
      minNativeVersionCode: 0,
      webBundleUrl: '',
      updatedAt: new Date().toISOString(),
    };
    if (!options.dryRun) {
      fs.writeFileSync(manifestPath, JSON.stringify(manifestPayload, null, 2), 'utf8');
    }
    const manifestArgs = [
      ...wrangler.baseArgs,
      'r2',
      'object',
      'put',
      manifestTarget,
      '--file',
      manifestPath,
      r2ModeFlag,
      '--content-type',
      'application/json',
    ];
    runStep(`Step 6/6: Upload Release Manifest (${manifestTarget})`, wrangler.command, manifestArgs, {
      cwd: REPO_ROOT,
      dryRun: options.dryRun,
    });
  }

  if (options.dryRun) {
    console.log('\nDry run complete — no build or upload executed.');
  } else {
    console.log(`\nDone! Uploaded ${versionLabel} APK to R2: ${options.target}`);
  }
}

try {
  main();
} catch (err) {
  console.error(`\n[apk-push] ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}
