#!/bin/bash

set -e

echo "Building Glassbox extension..."

BUILD_DIR="build"
ZIP_NAME="glassbox.zip"

if [ -d "$BUILD_DIR" ]; then
  echo "Cleaning existing build directory..."
  rm -rf "$BUILD_DIR"
fi

mkdir -p "$BUILD_DIR"

echo "Copying extension files..."
cp manifest.json "$BUILD_DIR/"
cp -r src "$BUILD_DIR/"
cp -r popup "$BUILD_DIR/"

if [ -d "icons" ]; then
  cp -r icons "$BUILD_DIR/"
else
  echo "Warning: icons/ directory not found. Extension will load without icons."
fi

echo "Removing development files from build..."
find "$BUILD_DIR" -name ".DS_Store" -delete 2>/dev/null || true
find "$BUILD_DIR" -name "*.map" -delete 2>/dev/null || true

echo "Creating zip archive..."
cd "$BUILD_DIR"
zip -r "../$ZIP_NAME" . -q
cd ..

echo ""
echo "Build complete!"
echo "  Build directory: $BUILD_DIR/"
echo "  Archive: $ZIP_NAME"
echo ""
echo "To load in Chrome:"
echo "  1. Open chrome://extensions/"
echo "  2. Enable 'Developer mode'"
echo "  3. Click 'Load unpacked' and select the build/ directory"
echo ""
echo "To publish:"
echo "  Upload $ZIP_NAME to Chrome Web Store"
