// npm run package: build first (package.json does that), then make the files an end user installs.
//  - release/                    manifest.json, main.js, styles.css: attach these to a GitHub release (BRAT / store)
//  - <out>/gameshipdeck-sync.zip   + .json version info. <out> is ../public/downloads inside the
//    GameShipDeck app (its "Download Plugin (.zip)" button), dist/ in a standalone plugin repo.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { createZip } from "./zip.mjs";

export const PLUGIN_FILES = Object.freeze(["manifest.json", "main.js", "styles.css"]);
export const ZIP_NAME = "gameshipdeck-sync.zip";

/** Checks manifest.json / versions.json / package.json agree. Returns the manifest. */
export function checkRelease(dir) {
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8"));
  const versions = JSON.parse(fs.readFileSync(path.join(dir, "versions.json"), "utf8"));
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
  const semver = /^\d+\.\d+\.\d+$/;
  const problems = [];
  for (const k of ["id", "name", "version", "minAppVersion", "description", "author"]) if (!manifest[k]) problems.push(`manifest.json is missing "${k}"`);
  if (!semver.test(manifest.version ?? "")) problems.push("manifest.json version must be x.y.z");
  if (!semver.test(manifest.minAppVersion ?? "")) problems.push("manifest.json minAppVersion must be x.y.z");
  if (/obsidian/i.test(manifest.id ?? "")) problems.push('manifest.json id must not contain "obsidian"');
  if (typeof versions !== "object" || Array.isArray(versions)) problems.push("versions.json must be an object");
  else {
    for (const [v, min] of Object.entries(versions)) if (!semver.test(v) || !semver.test(String(min))) problems.push(`versions.json entry ${v} → ${min} must be x.y.z → x.y.z`);
    if (versions[manifest.version] !== manifest.minAppVersion)
      problems.push(`versions.json must map ${manifest.version} → ${manifest.minAppVersion} (manifest.json)`);
  }
  if (pkg.version !== manifest.version) problems.push(`package.json version ${pkg.version} ≠ manifest.json ${manifest.version}`);
  if (problems.length) throw new Error(problems.join("\n"));
  return manifest;
}

/** Zip with the plugin folder inside, so unzipping into .obsidian/plugins/ is the whole install. */
export function buildZip(dir) {
  const manifest = checkRelease(dir);
  const entries = PLUGIN_FILES.map((f) => {
    const file = path.join(dir, f);
    if (!fs.existsSync(file)) throw new Error(`${f} is missing: run npm run build first`);
    return { name: `${manifest.id}/${f}`, data: fs.readFileSync(file) };
  });
  return { manifest, zip: createZip(entries) };
}

/**
 * Inside the GameShipDeck app repo: <web app>/public/downloads (served by the app's Download button). The web app is
 * apps/web in the npm workspaces monorepo, or the repo root in older checkouts.
 * As a standalone plugin repo: dist/. PLUGIN_OUT_DIR overrides both.
 */
export function defaultOutDir(dir) {
  if (process.env.PLUGIN_OUT_DIR) return path.resolve(process.env.PLUGIN_OUT_DIR);
  const parent = path.resolve(dir, "..");
  const isWebApp = (app) => fs.existsSync(path.join(app, "public")) && fs.existsSync(path.join(app, "app"));
  for (const app of [path.join(parent, "apps", "web"), parent]) if (isWebApp(app)) return path.join(app, "public", "downloads");
  return path.join(dir, "dist");
}

export function packagePlugin(dir, outDir) {
  const { manifest, zip } = buildZip(dir);
  const release = path.join(dir, "release");
  fs.mkdirSync(release, { recursive: true });
  for (const f of PLUGIN_FILES) fs.copyFileSync(path.join(dir, f), path.join(release, f));
  fs.mkdirSync(outDir, { recursive: true });
  const zipPath = path.join(outDir, ZIP_NAME);
  fs.writeFileSync(zipPath, zip);
  const info = {
    id: manifest.id,
    name: manifest.name,
    version: manifest.version,
    minAppVersion: manifest.minAppVersion,
    file: ZIP_NAME,
    bytes: zip.length,
    sha256: crypto.createHash("sha256").update(zip).digest("hex"),
    builtAt: new Date().toISOString(),
  };
  fs.writeFileSync(path.join(outDir, ZIP_NAME.replace(/\.zip$/, ".json")), JSON.stringify(info, null, 2) + "\n");
  return { zipPath, info };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  try {
    const { zipPath, info } = packagePlugin(dir, defaultOutDir(dir));
    console.log(`Packaged ${info.name} ${info.version} (min Obsidian ${info.minAppVersion}): ${path.relative(process.cwd(), zipPath)} · ${info.bytes} bytes`);
    console.log(`Release assets for GitHub (BRAT / community store): ${path.relative(process.cwd(), path.join(dir, "release"))}/ ${PLUGIN_FILES.join(", ")}`);
  } catch (e) {
    console.error(`Package failed:\n${e.message}`);
    process.exit(1);
  }
}
