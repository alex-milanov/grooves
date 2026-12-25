/** Detect and read xAmplR pad-kit zip exports (`metadata.json` + `samples/`). */

const METADATA_JSON = 'metadata.json';

const zipFiles = (zip) => Object.values(zip?.files ?? {}).filter((f) => !f.dir);

/** Prefer a root entry, otherwise the shallowest matching path. */
export const findZipFile = (zip, basename) => {
  const want = String(basename ?? '').toLowerCase();
  const matches = zipFiles(zip).filter((f) => {
    const name = String(f.name ?? '').replace(/\\/g, '/');
    return name.toLowerCase() === want || name.toLowerCase().endsWith(`/${want}`);
  });
  if (!matches.length) return null;
  return matches.slice().sort((a, b) => a.name.length - b.name.length)[0];
};

export const findMetadataFile = (zip) => findZipFile(zip, METADATA_JSON);

/**
 * True when parsed JSON looks like an xAmplR pad-kit export.
 * xAmplR writes `{ version, exportDate, pads }` and does not set a format/app field.
 */
export const isXamplrMetadata = (meta) => {
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) return false;
  if (!meta.pads || typeof meta.pads !== 'object' || Array.isArray(meta.pads)) return false;
  return Object.values(meta.pads).some(
    (row) =>
      row &&
      typeof row === 'object' &&
      Object.values(row).some((pad) => pad && typeof pad === 'object' && pad.file),
  );
};

export const parseXamplrMetadata = (text) => {
  const meta = JSON.parse(text);
  if (!isXamplrMetadata(meta)) {
    throw new Error('Invalid xAmplR kit: metadata.json is missing pads');
  }
  return meta;
};

/** Resolve a metadata `file` path, including kits nested in a wrapping folder. */
export const findKitSampleFile = (zip, metaFile, metadataPath = METADATA_JSON) => {
  const rel = String(metaFile ?? '').replace(/\\/g, '/');
  if (!rel) return null;
  const direct = zip.file(rel);
  if (direct) return direct;

  const metaDir = String(metadataPath ?? '')
    .replace(/\\/g, '/')
    .replace(/[^/]+$/, '');
  if (metaDir) {
    const nested = zip.file(`${metaDir}${rel}`);
    if (nested) return nested;
  }
  return findZipFile(zip, rel.split('/').pop());
};

export const kitNameFromFilename = (filename) => {
  const stem = String(filename || 'xamplr-kit')
    .replace(/\.zip$/i, '')
    .trim();
  return (
    stem
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '') || 'xamplr_kit'
  );
};

export const uniqueKitName = (kits, base) => {
  const taken = new Set([...Object.keys(kits?.samples ?? {}), ...Object.keys(kits?.loops ?? {})]);
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base}_${n}`)) n += 1;
  return `${base}_${n}`;
};

const numericKeys = (obj) =>
  Object.keys(obj ?? {}).sort((a, b) => {
    const na = Number(a);
    const nb = Number(b);
    if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
    return String(a).localeCompare(String(b));
  });

/** Pad sample names in row-major order (`0-0`, `0-1`, …). */
export const padsInOrder = (meta) =>
  numericKeys(meta?.pads).flatMap((row) =>
    numericKeys(meta.pads[row])
      .map((col) => meta.pads[row][col]?.name)
      .filter(Boolean),
  );

/** Credits from pad ids. xAmplR stores Freesound ids and does not include license text. */
export const attributionFromXamplrMeta = (meta, kitName) => {
  const attribution = {};
  Object.values(meta?.pads ?? {}).forEach((row) => {
    Object.values(row ?? {}).forEach((pad) => {
      if (!pad?.name) return;
      const id = pad.id;
      attribution[`${kitName}/${pad.name}`] = {
        source: id != null ? 'Freesound' : 'xAmplR kit',
        title: pad.name,
        ...(id != null ? { id, url: `https://freesound.org/s/${id}/` } : {}),
        license: 'unknown',
      };
    });
  });
  return attribution;
};
