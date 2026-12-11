// Describes the phone app's Android code, exported by `expo export`, as an update the
// installed app downloads by itself (served by AppUpdateController).
// Usage: node app-update.mjs <export folder> <public config json>
// Writes <export folder>/update.json and ../current.json next to it.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const [dir, configFile] = process.argv.slice(2);
const expoClient = JSON.parse(readFileSync(configFile, 'utf8'));
const runtimeVersion = expoClient.runtimeVersion;
if (typeof runtimeVersion !== 'string' || !runtimeVersion) throw new Error('The app config has no runtimeVersion.');

const types = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', ttf: 'font/ttf', otf: 'font/otf', json: 'application/json', mp3: 'audio/mpeg', wav: 'audio/wav' };
const describe = (path, ext, contentType) => {
  const data = readFileSync(join(dir, path));
  return {
    path,
    hash: createHash('sha256').update(data).digest('base64url'),
    key: createHash('md5').update(data).digest('hex'),
    contentType: contentType ?? types[ext] ?? 'application/octet-stream',
    fileExtension: `.${ext}`,
  };
};

const android = JSON.parse(readFileSync(join(dir, 'metadata.json'), 'utf8')).fileMetadata.android;
const launchAsset = describe(android.bundle, 'bundle', 'application/javascript');
const assets = android.assets.map((a) => describe(a.path, a.ext));
// The same code always gets the same id, so phones that have it are told there is nothing new.
const h = createHash('sha256').update([launchAsset.hash, ...assets.map((a) => a.hash)].join('|')).digest('hex');
const id = `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;

writeFileSync(join(dir, 'update.json'), JSON.stringify({ id, createdAt: new Date().toISOString(), runtimeVersion, launchAsset, assets, expoClient }));
writeFileSync(join(dirname(dir), 'current.json'), JSON.stringify({ runtimeVersion }));
console.log(`App update ${id} for runtime ${runtimeVersion}: ${assets.length} assets.`);
