import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { unzipSync } from 'fflate';
import { parseManifest, referencedImages, type Manifest } from '@tabletop/shared';

export interface Asset {
  type: string;
  data: Buffer;
}

export interface LoadedBox {
  manifest: Manifest;
  assets: Map<string, Asset>;
  /** Images the manifest references but the box does not contain. */
  missing: string[];
}

const MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
};

export function mimeFor(p: string): string | null {
  return MIME[path.extname(p).toLowerCase()] ?? null;
}

export class BoxError extends Error {
  constructor(
    message: string,
    public details: string[] = [],
  ) {
    super(message);
  }
}

/** Normalise a path inside a box and refuse anything that escapes it. */
export function cleanPath(p: string): string | null {
  const norm = path.posix.normalize(p.replace(/\\/g, '/')).replace(/^\/+/, '');
  if (norm.startsWith('..') || norm.includes('/../') || norm === '.') return null;
  return norm;
}

function fromFiles(files: Map<string, Buffer>): LoadedBox {
  // Allow box.json to live inside a single top-level folder.
  const manifestPath = [...files.keys()]
    .filter((p) => p === 'box.json' || p.endsWith('/box.json'))
    .sort((a, b) => a.length - b.length)[0];
  if (!manifestPath) throw new BoxError('The box has no box.json');
  const prefix = manifestPath.slice(0, -'box.json'.length);

  let json: unknown;
  try {
    json = JSON.parse(files.get(manifestPath)!.toString('utf8'));
  } catch (e) {
    throw new BoxError(`box.json is not valid JSON: ${(e as Error).message}`);
  }
  const parsed = parseManifest(json);
  if (!parsed.ok) throw new BoxError('box.json has errors', parsed.errors);

  const assets = new Map<string, Asset>();
  for (const [p, data] of files) {
    if (!p.startsWith(prefix)) continue;
    const rel = cleanPath(p.slice(prefix.length));
    const type = rel && mimeFor(rel);
    if (rel && type) assets.set(rel, { type, data });
  }
  const missing = referencedImages(parsed.manifest).filter((p) => !assets.has(cleanPath(p) ?? p));
  return { manifest: parsed.manifest, assets, missing };
}

export function loadBoxFromZip(zip: Uint8Array): LoadedBox {
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(zip);
  } catch {
    throw new BoxError('That file is not a valid .zip');
  }
  const files = new Map<string, Buffer>();
  for (const [p, data] of Object.entries(entries)) {
    if (p.endsWith('/')) continue;
    const clean = cleanPath(p);
    if (clean && !clean.startsWith('__MACOSX/')) files.set(clean, Buffer.from(data));
  }
  return fromFiles(files);
}

export async function loadBoxFromDir(dir: string): Promise<LoadedBox> {
  const files = new Map<string, Buffer>();
  async function walk(rel: string) {
    for (const ent of await readdir(path.join(dir, rel), { withFileTypes: true })) {
      const r = rel ? `${rel}/${ent.name}` : ent.name;
      if (ent.isDirectory()) await walk(r);
      else files.set(r, await readFile(path.join(dir, r)));
    }
  }
  await walk('');
  return fromFiles(files);
}
