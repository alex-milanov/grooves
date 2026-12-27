#!/usr/bin/env node
/**
 * Generate web, Android, and iOS icon assets from the committed masters.
 * SVG sources live beside the masters; this step resizes the PNGs so CI does
 * not need an SVG rasterizer.
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Jimp from 'jimp';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const ICON_DIR = path.join(ROOT, 'assets', 'icon');
const APP_ICON_SVG = path.join(ICON_DIR, 'app-icon.svg');
const MARK_SVG = path.join(ICON_DIR, 'mark.svg');
const APP_ICON_PNG = path.join(ICON_DIR, 'app-icon.png');
const MARK_PNG = path.join(ICON_DIR, 'mark.png');
const SRC_ASSETS = path.join(ROOT, 'src', 'assets');
const ANDROID_NATIVE_RES = path.join(ROOT, 'native', 'android', 'res');
const ANDROID_RES = path.join(ROOT, 'android', 'app', 'src', 'main', 'res');
const IOS_APPICON = path.join(ROOT, 'ios', 'App', 'App', 'Assets.xcassets', 'AppIcon.appiconset');

const BG = 0x27252dff;
const MINT = { r: 220, g: 247, b: 225 };

const LAUNCHER_SIZES = [
  { dir: 'mipmap-mdpi', size: 48, foreground: 108 },
  { dir: 'mipmap-hdpi', size: 72, foreground: 162 },
  { dir: 'mipmap-xhdpi', size: 96, foreground: 216 },
  { dir: 'mipmap-xxhdpi', size: 144, foreground: 324 },
  { dir: 'mipmap-xxxhdpi', size: 192, foreground: 432 },
];

const SPLASH_SIZES = [
  { dir: 'drawable', width: 480, height: 320 },
  { dir: 'drawable-port-mdpi', width: 320, height: 480 },
  { dir: 'drawable-port-hdpi', width: 480, height: 800 },
  { dir: 'drawable-port-xhdpi', width: 720, height: 1280 },
  { dir: 'drawable-port-xxhdpi', width: 960, height: 1600 },
  { dir: 'drawable-port-xxxhdpi', width: 1280, height: 1920 },
  { dir: 'drawable-land-mdpi', width: 480, height: 320 },
  { dir: 'drawable-land-hdpi', width: 800, height: 480 },
  { dir: 'drawable-land-xhdpi', width: 1280, height: 720 },
  { dir: 'drawable-land-xxhdpi', width: 1600, height: 960 },
  { dir: 'drawable-land-xxxhdpi', width: 1920, height: 1280 },
];

const ensureDir = (dir) => fs.mkdirSync(dir, { recursive: true });

const commandExists = (command) => {
  const result = spawnSync(command, ['-version'], { stdio: 'ignore' });
  return result.status === 0;
};

/** Refresh PNG masters from SVG when ImageMagick is available. */
const refreshMastersFromSvg = () => {
  if (!commandExists('convert')) {
    console.log('ImageMagick convert not found; using committed PNG masters.');
    return;
  }
  const tmp = path.join(ROOT, '.tmp', 'icon-masters');
  ensureDir(tmp);
  const appRaw = path.join(tmp, 'app-icon-raw.png');
  const markRaw = path.join(tmp, 'mark-raw.png');
  const appRender = spawnSync(
    'convert',
    [APP_ICON_SVG, '-background', 'none', `PNG32:${appRaw}`],
    { stdio: 'inherit' },
  );
  if (appRender.status !== 0) {
    throw new Error('Failed to rasterize assets/icon/app-icon.svg');
  }

  const noRectSvg = path.join(tmp, 'mark-src.svg');
  fs.writeFileSync(noRectSvg, fs.readFileSync(APP_ICON_SVG, 'utf8').replace(/<rect[^/]*\/>/, ''));
  const markRender = spawnSync(
    'convert',
    [noRectSvg, '-background', 'none', `PNG32:${markRaw}`],
    { stdio: 'inherit' },
  );
  if (markRender.status !== 0) {
    throw new Error('Failed to rasterize the shape-only mark');
  }

  const punch = spawnSync(
    'python3',
    ['-c', PUNCH_MASTERS_PY, appRaw, markRaw, APP_ICON_PNG, MARK_PNG],
    { stdio: 'inherit' },
  );
  if (punch.status !== 0) {
    throw new Error('Failed to punch icon master transparency');
  }
  console.log('Refreshed assets/icon/app-icon.png and mark.png from SVG');
};

const PUNCH_MASTERS_PY = `
from PIL import Image, ImageDraw
import sys
app_raw, mark_raw, app_out, mark_out = sys.argv[1:]
app = Image.open(app_raw).convert('RGBA')
w, h = app.size
# ImageMagick keeps a white matte; rebuild the rounded-tile alpha instead of punching near-white only.
scale = 4
radius = int(round(180 * w / 1024))
mask_hi = Image.new('L', (w * scale, h * scale), 0)
ImageDraw.Draw(mask_hi).rounded_rectangle(
    [0, 0, w * scale - 1, h * scale - 1],
    radius=radius * scale,
    fill=255,
)
mask = mask_hi.resize((w, h), Image.LANCZOS)
src = app.load()
cov = mask.load()
DARK = (39, 37, 45)
out = Image.new('RGBA', (w, h), (0, 0, 0, 0))
dst = out.load()
for y in range(h):
    for x in range(w):
        alpha = cov[x, y]
        if alpha == 0:
            continue
        if alpha < 255:
            dst[x, y] = (DARK[0], DARK[1], DARK[2], alpha)
        else:
            r, g, b, _a = src[x, y]
            dst[x, y] = (r, g, b, 255)
out.save(app_out)

src = Image.open(mark_raw).convert('RGBA')
w, h = src.size
mark = Image.new('RGBA', (w, h), (0, 0, 0, 0))
sp = src.load(); mp = mark.load()
MINT = (220, 247, 225)
DARK = (39, 37, 45)
WHITE = (255, 255, 255)

def dist(a, b):
    return abs(a[0]-b[0]) + abs(a[1]-b[1]) + abs(a[2]-b[2])

for y in range(h):
    for x in range(w):
        r, g, b, a = sp[x, y]
        rgb = (r, g, b)
        if dist(rgb, MINT) <= 80 and dist(rgb, DARK) > 40 and dist(rgb, WHITE) > 40:
            alpha = max(0, min(255, 255 - dist(rgb, MINT)))
            mp[x, y] = (255, 255, 255, alpha if alpha > 20 else 0)
        elif dist(rgb, MINT) <= 140 and dist(rgb, WHITE) > 30 and g > r and g > b:
            alpha = max(0, min(255, int(255 * (g - 80) / 167)))
            mp[x, y] = (255, 255, 255, alpha)
bbox = mark.getbbox()
trimmed = mark.crop(bbox)
tw, th = trimmed.size
side = int(max(tw, th) * 1.10)
square = Image.new('RGBA', (side, side), (0, 0, 0, 0))
square.paste(trimmed, ((side - tw)//2, (side - th)//2), trimmed)
square.resize((1024, 1024), Image.LANCZOS).save(mark_out)
`;

const writePng = async (image, file) => {
  ensureDir(path.dirname(file));
  await image.writeAsync(file);
};

const resizeSquare = (image, size) => image.clone().resize(size, size);

const flattenOnBg = (image, size) => {
  const canvas = new Jimp(size, size, BG);
  const fitted = resizeSquare(image, size);
  canvas.composite(fitted, 0, 0);
  return canvas;
};

const circleCrop = (image, size) => {
  const fitted = resizeSquare(image, size);
  const radius = size / 2;
  fitted.scan(0, 0, size, size, function scan(x, y, idx) {
    const dx = x + 0.5 - radius;
    const dy = y + 0.5 - radius;
    if (dx * dx + dy * dy > radius * radius) {
      this.bitmap.data[idx + 3] = 0;
    }
  });
  return fitted;
};

const tintMark = (mark, size) => {
  const fitted = resizeSquare(mark, size);
  fitted.scan(0, 0, size, size, function scan(x, y, idx) {
    const alpha = this.bitmap.data[idx + 3];
    this.bitmap.data[idx] = MINT.r;
    this.bitmap.data[idx + 1] = MINT.g;
    this.bitmap.data[idx + 2] = MINT.b;
    this.bitmap.data[idx + 3] = alpha;
  });
  return fitted;
};

/** Adaptive foreground keeps the mark inside Android's 66/108 safe zone. */
const adaptiveForeground = (mark, size) => {
  const canvas = new Jimp(size, size, 0x00000000);
  const safe = Math.round(size * 66 / 108);
  const glyph = tintMark(mark, safe);
  const offset = Math.round((size - safe) / 2);
  canvas.composite(glyph, offset, offset);
  return canvas;
};

const splashImage = (mark, width, height) => {
  const canvas = new Jimp(width, height, BG);
  const side = Math.round(Math.min(width, height) * 0.36);
  const icon = tintMark(mark, side);
  canvas.composite(icon, Math.round((width - side) / 2), Math.round((height - side) / 2));
  return canvas;
};

const writeAndroidTree = async (resRoot, appIcon, mark) => {
  if (!resRoot) return;
  for (const { dir, size, foreground } of LAUNCHER_SIZES) {
    const outDir = path.join(resRoot, dir);
    ensureDir(outDir);
    const launcher = resizeSquare(appIcon, size);
    await writePng(launcher, path.join(outDir, 'ic_launcher.png'));
    await writePng(circleCrop(appIcon, size), path.join(outDir, 'ic_launcher_round.png'));
    await writePng(adaptiveForeground(mark, foreground), path.join(outDir, 'ic_launcher_foreground.png'));
  }

  for (const { dir, width, height } of SPLASH_SIZES) {
    await writePng(splashImage(mark, width, height), path.join(resRoot, dir, 'splash.png'));
  }

  const valuesDir = path.join(resRoot, 'values');
  ensureDir(valuesDir);
  fs.writeFileSync(
    path.join(valuesDir, 'ic_launcher_background.xml'),
    `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">#27252d</color>
</resources>
`,
  );
};

const writeIosIcon = async (appIcon) => {
  if (!fs.existsSync(IOS_APPICON)) return;
  const icon = flattenOnBg(appIcon, 1024);
  await writePng(icon, path.join(IOS_APPICON, 'AppIcon-1024.png'));
  const contentsPath = path.join(IOS_APPICON, 'Contents.json');
  if (fs.existsSync(contentsPath)) {
    const contents = JSON.parse(fs.readFileSync(contentsPath, 'utf8'));
    for (const image of contents.images || []) {
      if (image.size === '1024x1024' || image.idiom === 'universal') {
        image.filename = 'AppIcon-1024.png';
      }
    }
    fs.writeFileSync(contentsPath, `${JSON.stringify(contents, null, 2)}\n`);
  }
  console.log('iOS AppIcon: ios/App/App/Assets.xcassets/AppIcon.appiconset');
};

async function main() {
  if (!fs.existsSync(APP_ICON_PNG) || !fs.existsSync(MARK_PNG)) {
    console.error('Missing assets/icon/app-icon.png or assets/icon/mark.png');
    process.exit(1);
  }

  refreshMastersFromSvg();

  const appIcon = await Jimp.read(APP_ICON_PNG);
  const mark = await Jimp.read(MARK_PNG);

  ensureDir(SRC_ASSETS);
  fs.copyFileSync(MARK_SVG, path.join(SRC_ASSETS, 'logo.svg'));
  await writePng(resizeSquare(appIcon, 32), path.join(SRC_ASSETS, 'favicon.png'));
  await writePng(flattenOnBg(appIcon, 180), path.join(SRC_ASSETS, 'apple-touch-icon.png'));
  await writePng(resizeSquare(appIcon, 512), path.join(SRC_ASSETS, 'app-icon.png'));
  console.log('Web assets: src/assets/logo.svg, favicon.png, apple-touch-icon.png, app-icon.png');

  await writeAndroidTree(ANDROID_NATIVE_RES, appIcon, mark);
  console.log('Android overlay icons: native/android/res');

  if (fs.existsSync(ANDROID_RES)) {
    await writeAndroidTree(ANDROID_RES, appIcon, mark);
    console.log('Android local icons: android/app/src/main/res');
  } else {
    console.log('android/ res not found; init/build will generate icons after cap add.');
  }

  await writeIosIcon(appIcon);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
