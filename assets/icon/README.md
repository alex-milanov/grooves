# Icon sources

Editable sources and raster masters for the Grooves icon pipeline.

| File | Role |
|---|---|
| `app-icon.svg` | Full tile: pixel-dark background and mint G-play mark |
| `mark.svg` | Shape only, transparent knockout. Used as the in-app header mask |
| `app-icon.png` | 1024×1024 master for favicon, launcher, Apple touch icon |
| `mark.png` | 1024×1024 transparent master for the header, splash, and adaptive foreground |

```bash
pnpm run generate:icons
```

That writes:

- `src/assets/logo.svg`, `favicon.png`, `apple-touch-icon.png`, `app-icon.png`
- local `native/android/res/mipmap-*` and splash drawables (gitignored)
- `android/app/src/main/res` when the local Cap tree exists
- iOS `AppIcon-1024.png` when `ios/` exists

`./bin/init.sh` and `./bin/build.sh` regenerate those files. `./bin/deploy.sh --build` goes through build.

If ImageMagick `convert` and Pillow are available, the same command refreshes the PNG masters from the SVGs first.
