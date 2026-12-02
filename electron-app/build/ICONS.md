# App Icons

Place your application icons in this directory for building platform-specific installers.

## Required Files

### macOS
- `icon.icns` - macOS app icon (1024x1024 PNG converted to ICNS format)

### Windows
- `icon.ico` - Windows app icon (256x256 PNG converted to ICO format)

### Linux
- `icon.png` - Linux app icon (512x512 PNG)

## Creating Icons

You can use existing DailyNotes branding/logo, or create new icons for the desktop app.

### Tools for Icon Conversion

**macOS ICNS:**
```bash
# Using iconutil (macOS only)
mkdir icon.iconset
sips -z 16 16     icon.png --out icon.iconset/icon_16x16.png
sips -z 32 32     icon.png --out icon.iconset/icon_16x16@2x.png
sips -z 32 32     icon.png --out icon.iconset/icon_32x32.png
sips -z 64 64     icon.png --out icon.iconset/icon_32x32@2x.png
sips -z 128 128   icon.png --out icon.iconset/icon_128x128.png
sips -z 256 256   icon.png --out icon.iconset/icon_128x128@2x.png
sips -z 256 256   icon.png --out icon.iconset/icon_256x256.png
sips -z 512 512   icon.png --out icon.iconset/icon_256x256@2x.png
sips -z 512 512   icon.png --out icon.iconset/icon_512x512.png
sips -z 1024 1024 icon.png --out icon.iconset/icon_512x512@2x.png
iconutil -c icns icon.iconset
```

**Windows ICO:**
```bash
# Using ImageMagick
convert icon.png -define icon:auto-resize=256,128,96,64,48,32,16 icon.ico
```

**Or use online tools:**
- https://cloudconvert.com/png-to-icns
- https://cloudconvert.com/png-to-ico

## Placeholder

If no icons are provided, Electron will use default icons during development and building.

For production releases, proper icons should be added to maintain branding consistency.
