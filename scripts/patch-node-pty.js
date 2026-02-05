#!/usr/bin/env node
/**
 * Patches node-pty to fix ASAR path resolution bug in Electron apps.
 *
 * Problem: node-pty's unixTerminal.js replaces 'app.asar' with 'app.asar.unpacked',
 * but if the path already contains 'app.asar.unpacked', it becomes 'app.asar.unpacked.unpacked'.
 *
 * This patch adds a check to only replace if not already unpacked.
 */

const fs = require('fs');
const path = require('path');

const unixTerminalPath = path.join(__dirname, '../node_modules/node-pty/lib/unixTerminal.js');

if (!fs.existsSync(unixTerminalPath)) {
  console.log('node-pty not found, skipping patch');
  process.exit(0);
}

let content = fs.readFileSync(unixTerminalPath, 'utf8');

// Check if already patched
if (content.includes('app.asar.unpacked')) {
  // Check if it has the fix (includes() check before replace)
  if (content.includes("!helperPath.includes('app.asar.unpacked')")) {
    console.log('node-pty already patched');
    process.exit(0);
  }
}

// Apply the patch
const originalCode = `helperPath = helperPath.replace('app.asar', 'app.asar.unpacked');
helperPath = helperPath.replace('node_modules.asar', 'node_modules.asar.unpacked');`;

const patchedCode = `// Only replace if not already unpacked (avoid app.asar.unpacked -> app.asar.unpacked.unpacked)
if (!helperPath.includes('app.asar.unpacked')) {
    helperPath = helperPath.replace('app.asar', 'app.asar.unpacked');
}
if (!helperPath.includes('node_modules.asar.unpacked')) {
    helperPath = helperPath.replace('node_modules.asar', 'node_modules.asar.unpacked');
}`;

if (content.includes(originalCode)) {
  content = content.replace(originalCode, patchedCode);
  fs.writeFileSync(unixTerminalPath, content);
  console.log('node-pty patched successfully');
} else {
  console.log('node-pty patch pattern not found (may already be patched or different version)');
}

// Fix spawn-helper permissions (they get lost during npm install)
const prebuildsDir = path.join(__dirname, '../node_modules/node-pty/prebuilds');
if (fs.existsSync(prebuildsDir)) {
  const platforms = fs.readdirSync(prebuildsDir);
  for (const platform of platforms) {
    const spawnHelper = path.join(prebuildsDir, platform, 'spawn-helper');
    if (fs.existsSync(spawnHelper)) {
      try {
        fs.chmodSync(spawnHelper, 0o755);
        console.log(`Fixed permissions for ${platform}/spawn-helper`);
      } catch (e) {
        console.log(`Could not fix permissions for ${platform}/spawn-helper: ${e.message}`);
      }
    }
  }
}
