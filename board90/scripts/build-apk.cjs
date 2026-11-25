// Build the signed Android APK: web build -> cap sync -> gradle assembleRelease -> release/Board90-<version>.apk
// Uses JAVA_HOME / ANDROID_HOME if set, otherwise the portable toolchain in ~/.board90-toolchain.
const { execSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const root = path.join(__dirname, '..');
const tc = path.join(os.homedir(), '.board90-toolchain');
const env = { ...process.env };
if (!env.JAVA_HOME) {
  const jdkDir = path.join(tc, 'jdk');
  const sub = fs.existsSync(jdkDir) ? fs.readdirSync(jdkDir).find((d) => d.startsWith('jdk')) : null;
  if (sub) env.JAVA_HOME = path.join(jdkDir, sub);
}
if (!env.ANDROID_HOME && fs.existsSync(path.join(tc, 'sdk'))) env.ANDROID_HOME = path.join(tc, 'sdk');
if (!env.JAVA_HOME || !env.ANDROID_HOME) {
  console.error('Need JAVA_HOME (JDK 21) and ANDROID_HOME (Android SDK 35).');
  process.exit(1);
}
fs.writeFileSync(path.join(root, 'android', 'local.properties'), `sdk.dir=${env.ANDROID_HOME.replace(/\\/g, '/')}\n`);

// Bake the OpenAI key into the Android bundle only (scrambled with a random salt; never printed).
function readKey() {
  for (const n of ['OPENAI_API_KEY', 'OPEN_API', 'OPENAI_KEY']) if (process.env[n]) return process.env[n].trim();
  for (const f of [path.join(root, '.env'), path.join(root, '..', '.env')]) {
    try {
      for (const line of fs.readFileSync(f, 'utf8').split(/\r?\n/)) {
        const i = line.indexOf('=');
        if (i > 0 && !line.trim().startsWith('#') && line.slice(0, i).toUpperCase().includes('OPEN'))
          return line.slice(i + 1).trim().replace(/^['"]|['"]$/g, '');
      }
    } catch { /* next */ }
  }
  return '';
}
const key = readKey();
if (key) {
  const salt = require('node:crypto').randomBytes(16);
  const data = Buffer.from(key, 'utf8').map((b, i) => b ^ salt[i % salt.length]);
  env.BOARD90_EMBED = `${salt.toString('hex')}.${Buffer.from(data).toString('base64').split('').reverse().join('')}`;
  console.log('OpenAI key: built into this APK');
} else console.log('OpenAI key: not found, the app will ask for it in Settings');
env.BOARD90_TARGET = 'android';

const run = (cmd, cwd = root) => execSync(cmd, { cwd, env, stdio: 'inherit' });
run('npx tsc --noEmit');
run('npx vite build');
run('npx cap sync android');
run(`"${path.join(root, 'android', process.platform === 'win32' ? 'gradlew.bat' : 'gradlew')}" assembleRelease`, path.join(root, 'android'));

const version = require(path.join(root, 'package.json')).version;
const out = path.join(root, 'android', 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk');
fs.mkdirSync(path.join(root, 'release'), { recursive: true });
const dest = path.join(root, 'release', `Board90-${version}.apk`);
fs.copyFileSync(out, dest);
console.log(`\nAPK ready: ${dest} (${(fs.statSync(dest).size / 1e6).toFixed(1)} MB)`);
