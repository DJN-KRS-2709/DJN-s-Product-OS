#!/usr/bin/env node

/**
 * Renames versioned DMG files to version-less names for stable download URLs
 */

const fs = require('fs');
const path = require('path');

const releaseDir = path.join(__dirname, '..', 'release');
const pkg = require('../package.json');
const version = pkg.version;

const renames = [
  { from: `PM OS-${version}-arm64.dmg`, to: 'PM.OS-arm64.dmg' },
  { from: `PM OS-${version}.dmg`, to: 'PM.OS-x64.dmg' },
  { from: `PM OS-${version}-x64.dmg`, to: 'PM.OS-x64.dmg' },
];

console.log('Renaming DMG files to version-less names...');

for (const { from, to } of renames) {
  const fromPath = path.join(releaseDir, from);
  const toPath = path.join(releaseDir, to);

  if (fs.existsSync(fromPath)) {
    // Remove existing target if it exists
    if (fs.existsSync(toPath)) {
      fs.unlinkSync(toPath);
    }
    fs.renameSync(fromPath, toPath);
    console.log(`  ${from} -> ${to}`);
  }
}

console.log('Done.');
