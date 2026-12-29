/**
 * Prepares an update of the app for the phones (no new APK) and checks it. PUBLISHES NOTHING: it
 * prints the command to run after a clear yes. See docs/MISES_A_JOUR.md.
 *
 *   cd apps/mobile && node scripts/prepare-update.mjs "What changes"
 *
 * Run it where apps/mobile/.env exists: the server address is written into the update, and an update
 * made without it would leave every phone without a server.
 */
import { execFileSync, execSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const stop = (why) => { console.error(`ARRÊT : ${why}`); process.exit(1); };
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
const message = process.argv[2]?.replace(/["`$\\]/g, '');
if (!message) stop('décrivez le changement, par exemple : node scripts/prepare-update.mjs "Correction de la page Sites"');

const { expo } = JSON.parse(readFileSync(join(root, 'app.json'), 'utf8'));
if (expo.runtimeVersion !== String(expo.android.versionCode)) stop('runtimeVersion et versionCode sont différents dans app.json.');
if (expo.version.endsWith('.0')) stop(`augmentez « version » dans app.json (${expo.version} est celle de l'APK), sinon le portail ne montrera pas qui est à jour.`);

git('fetch', '-q', 'origin', 'main');
if (git('status', '--porcelain')) stop('des fichiers ne sont pas enregistrés dans git.');
if (git('rev-parse', 'HEAD') !== git('rev-parse', 'origin/main')) stop('ce code n’est pas exactement celui de main.');

const envFile = join(root, '.env');
if (!existsSync(envFile)) stop('apps/mobile/.env est absent.');
const url = /^EXPO_PUBLIC_SUPABASE_URL=["']?(https:\/\/[^"'\s]+)/m.exec(readFileSync(envFile, 'utf8'))?.[1];
if (!url) stop('EXPO_PUBLIC_SUPABASE_URL est vide dans .env.');

execSync('npx expo export --platform android --output-dir dist --clear', { cwd: root, stdio: 'inherit' });
const files = readdirSync(join(root, 'dist'), { recursive: true }).map(String).filter((f) => /\.(hbc|js)$/.test(f));
if (!files.some((f) => readFileSync(join(root, 'dist', f)).includes(url))) stop('l’adresse du serveur n’est pas dans la mise à jour.');

console.log(`\nPrêt : version ${expo.version}, pour les téléphones qui ont l’APK ${expo.runtimeVersion}. Rien n’est publié.`);
console.log(`Après accord : npx eas-cli update --channel production --platform android --environment production --skip-bundler --input-dir dist --message "${message}"`);
