#!/usr/bin/env node

/**
 * PM OS Release Script
 *
 * 1. Generates changelog from conventional commits
 * 2. Creates a GitHub Enterprise release with DMGs
 * 3. Updates workspace version file to notify users
 *
 * Prerequisites:
 *   - gh CLI installed and authenticated with GHE
 *   - DMGs already built (npm run make:dmg)
 *
 * Usage:
 *   npm run release:notify                  # Release current version
 *   npm run release:notify -- --notes "..." # Override release notes
 *   npm run release:notify -- --dry-run     # Preview without publishing
 */

const { execSync, spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

// Parse arguments
const args = process.argv.slice(2);
let customNotes = '';
let dryRun = false;

for (let i = 0; i < args.length; i++) {
  if (args[i] === '--notes' && args[i + 1]) {
    customNotes = args[i + 1];
    i++;
  } else if (args[i] === '--dry-run') {
    dryRun = true;
  }
}

// Configuration
const GHE_HOST = 'ghe.spotify.net';
const GHE_REPO = 'jamals/pm-os';
const DOWNLOAD_PAGE_URL = 'https://snow.spotify.net/s/pm-os/download.html';
const projectRoot = path.join(__dirname, '..');
const packageJsonPath = path.join(projectRoot, 'package.json');
const changelogPath = path.join(projectRoot, 'CHANGELOG.md');
const releaseDir = path.join(projectRoot, 'release');
const workspaceRoot = process.env.WORKSPACE_ROOT || path.join(require('os').homedir(), 'workspace');
const versionFilePath = path.join(workspaceRoot, 'pm-os-version.json');

// Conventional commit types
const COMMIT_TYPES = {
  feat: { title: 'Features', emoji: '✨' },
  fix: { title: 'Bug Fixes', emoji: '🐛' },
  perf: { title: 'Performance', emoji: '⚡' },
  refactor: { title: 'Refactoring', emoji: '♻️' },
  docs: { title: 'Documentation', emoji: '📚' },
  style: { title: 'Styling', emoji: '💄' },
  test: { title: 'Tests', emoji: '✅' },
  build: { title: 'Build', emoji: '📦' },
  ci: { title: 'CI/CD', emoji: '🔧' },
  chore: { title: 'Chores', emoji: '🔨' }
};

function run(cmd, options = {}) {
  console.log(`> ${cmd}`);
  const result = execSync(cmd, { encoding: 'utf8', cwd: projectRoot, ...options });
  // When stdio: 'inherit' is used, result is null
  return result ? result.trim() : '';
}

function runSafe(cmd, options = {}) {
  try {
    return execSync(cmd, { encoding: 'utf8', cwd: projectRoot, stdio: 'pipe', ...options }).trim();
  } catch {
    return '';
  }
}

// Retry a function with exponential backoff
async function retry(fn, { retries = 3, delay = 5000, label = 'operation' } = {}) {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (attempt === retries) throw err;
      console.log(`      Retry ${attempt}/${retries} for ${label}: ${err.message}`);
      await new Promise(r => setTimeout(r, delay * attempt));
    }
  }
}

function readPackageVersion() {
  const pkg = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));
  return pkg.version;
}

function getLastReleaseTag() {
  const tags = runSafe('git tag --sort=-version:refname');
  if (!tags) return null;
  const versionTags = tags.split('\n').filter(t => /^v?\d+\.\d+\.\d+/.test(t));
  return versionTags[0] || null;
}

function getCommitsSince(since) {
  const range = since ? `${since}..HEAD` : 'HEAD~50..HEAD';
  const format = '%H|%s';

  try {
    const log = runSafe(`git log ${range} --format="${format}" --no-merges`);
    if (!log) return [];
    return log.split('\n').filter(Boolean).map(line => {
      const [hash, ...rest] = line.split('|');
      return { hash: hash.slice(0, 7), subject: rest.join('|') };
    });
  } catch {
    return [];
  }
}

function parseConventionalCommit(subject) {
  const match = subject.match(/^(\w+)(?:\(([^)]+)\))?:\s*(.+)$/);
  if (!match) return null;
  const [, type, scope, message] = match;
  if (!COMMIT_TYPES[type]) return null;
  return { type, scope, message };
}

function generateChangelog(commits, version) {
  const grouped = {};
  const other = [];

  for (const commit of commits) {
    const parsed = parseConventionalCommit(commit.subject);
    if (parsed) {
      if (!grouped[parsed.type]) grouped[parsed.type] = [];
      grouped[parsed.type].push({ ...parsed, hash: commit.hash });
    } else {
      other.push(commit);
    }
  }

  let changelog = `## v${version} (${new Date().toISOString().split('T')[0]})\n\n`;
  let summary = [];

  for (const [type, typeInfo] of Object.entries(COMMIT_TYPES)) {
    if (grouped[type]?.length) {
      changelog += `### ${typeInfo.emoji} ${typeInfo.title}\n\n`;
      for (const commit of grouped[type]) {
        const scope = commit.scope ? `**${commit.scope}:** ` : '';
        changelog += `- ${scope}${commit.message} (${commit.hash})\n`;
        if (type === 'feat' || type === 'fix') {
          summary.push(`${typeInfo.emoji} ${commit.message}`);
        }
      }
      changelog += '\n';
    }
  }

  if (other.length && Object.keys(grouped).length === 0) {
    changelog += `### Changes\n\n`;
    for (const commit of other.slice(0, 10)) {
      changelog += `- ${commit.subject} (${commit.hash})\n`;
      summary.push(commit.subject);
    }
    changelog += '\n';
  }

  const shortSummary = summary.slice(0, 3).join('; ');
  return { changelog, summary: shortSummary || `Version ${version}` };
}

function updateChangelogFile(newEntry) {
  let existing = '';
  if (fs.existsSync(changelogPath)) {
    existing = fs.readFileSync(changelogPath, 'utf8');
    existing = existing.replace(/^# Changelog\n\n/, '');
  }
  const content = `# Changelog\n\n${newEntry}${existing}`;
  fs.writeFileSync(changelogPath, content);
}

function findDmgFiles() {
  const files = [];
  // Use version-less filenames for stable download URLs
  const patterns = [
    'PM.OS-arm64.dmg',
    'PM.OS-x64.dmg'
  ];

  for (const pattern of patterns) {
    const filePath = path.join(releaseDir, pattern);
    if (fs.existsSync(filePath)) {
      files.push(filePath);
    }
  }

  return files;
}

async function main() {
  const version = readPackageVersion();
  const tag = `v${version}`;

  console.log('='.repeat(50));
  console.log(`PM OS Release - ${tag}${dryRun ? ' (DRY RUN)' : ''}`);
  console.log('='.repeat(50));

  // Step 1: Find DMG files
  console.log('\n[1/5] Looking for DMG files...');
  const dmgFiles = findDmgFiles();

  if (dmgFiles.length === 0) {
    console.error('\nError: No DMG files found in release/');
    console.error('Run "npm run make:dmg" first.');
    process.exit(1);
  }

  for (const file of dmgFiles) {
    console.log(`      Found: ${path.basename(file)}`);
  }

  // Step 2: Generate changelog
  console.log('\n[2/5] Generating changelog...');
  const lastTag = getLastReleaseTag();
  console.log(`      Last release: ${lastTag || 'none'}`);

  const commits = getCommitsSince(lastTag);
  console.log(`      Commits: ${commits.length}`);

  const { changelog, summary } = generateChangelog(commits, version);
  const releaseNotes = customNotes || summary;

  updateChangelogFile(changelog);
  console.log('      Updated: CHANGELOG.md');

  // Step 3: Create GHE release
  console.log('\n[3/5] Creating GitHub Enterprise release...');

  // Check if gh is authenticated with GHE
  const ghEnv = { ...process.env, GH_HOST: GHE_HOST };
  const ghAuth = runSafe(`gh auth status`, { env: ghEnv });
  if (!ghAuth.includes('Logged in')) {
    console.error(`\nError: Not authenticated with ${GHE_HOST}`);
    console.error(`Run: gh auth login --hostname ${GHE_HOST}`);
    process.exit(1);
  }

  const gheReleaseUrl = `https://${GHE_HOST}/${GHE_REPO}/releases/tag/${tag}`;
  const downloadUrl = DOWNLOAD_PAGE_URL; // Users go to snow, which links to GHE

  if (dryRun) {
    console.log('      [DRY RUN] Would create release:', tag);
    console.log('      [DRY RUN] Would upload:', dmgFiles.map(f => path.basename(f)).join(', '));
  } else {
    const releaseBody = `${releaseNotes}\n\n---\n\n${changelog}`;

    // Step 3a: Delete existing release if it exists
    try {
      runSafe(`gh release delete ${tag} --repo ${GHE_REPO} --yes`, { env: ghEnv });
      runSafe(`git tag -d ${tag}`);
      runSafe(`git push origin :refs/tags/${tag}`);
    } catch {
      // Tag may not exist, that's ok
    }

    // Step 3b: Create release as DRAFT first (no assets)
    console.log('      Creating draft release...');
    const notesFile = path.join(projectRoot, '.release-notes.tmp');
    fs.writeFileSync(notesFile, releaseBody);

    try {
      const createCmd = `gh release create ${tag} --repo ${GHE_REPO} --title "PM OS ${tag}" --notes-file "${notesFile}" --draft`;
      run(createCmd, { stdio: 'inherit', env: ghEnv });
    } finally {
      if (fs.existsSync(notesFile)) fs.unlinkSync(notesFile);
    }

    // Step 3c: Upload assets with retry logic
    console.log('      Uploading DMG files (this may take a few minutes)...');
    for (const dmgFile of dmgFiles) {
      const fileName = path.basename(dmgFile);
      console.log(`      Uploading ${fileName}...`);
      await retry(
        () => {
          run(`gh release upload ${tag} "${dmgFile}" --repo ${GHE_REPO} --clobber`, { stdio: 'inherit', env: ghEnv });
        },
        { retries: 3, delay: 10000, label: fileName }
      );
    }

    // Step 3d: Verify all assets were uploaded
    console.log('      Verifying uploads...');
    const assetsJson = runSafe(`gh release view ${tag} --repo ${GHE_REPO} --json assets`, { env: ghEnv });
    const assets = assetsJson ? JSON.parse(assetsJson).assets : [];
    const uploadedNames = assets.map(a => a.name);
    const expectedNames = dmgFiles.map(f => path.basename(f));
    const missing = expectedNames.filter(n => !uploadedNames.includes(n));

    if (missing.length > 0) {
      console.error(`\nError: Missing assets after upload: ${missing.join(', ')}`);
      console.error('Release left as draft. Re-run to retry.');
      process.exit(1);
    }

    // Step 3e: Publish the release (remove draft status)
    console.log('      Publishing release...');
    run(`gh release edit ${tag} --repo ${GHE_REPO} --draft=false`, { env: ghEnv });

    console.log(`      Created: ${gheReleaseUrl}`);
  }

  // Step 4: Update workspace version file
  console.log('\n[4/5] Updating workspace version file...');

  if (!fs.existsSync(workspaceRoot)) {
    console.error(`\nError: Workspace not found at ${workspaceRoot}`);
    console.error('Set WORKSPACE_ROOT environment variable.');
    process.exit(1);
  }

  const versionData = {
    version,
    downloadUrl,
    releaseNotes,
    releasedAt: new Date().toISOString()
  };

  if (dryRun) {
    console.log('      [DRY RUN] Would write:', JSON.stringify(versionData, null, 2));
  } else {
    fs.writeFileSync(versionFilePath, JSON.stringify(versionData, null, 2) + '\n');
    console.log(`      Updated: ${versionFilePath}`);
  }

  // Step 5: Commit and push workspace
  console.log('\n[5/5] Pushing workspace changes...');

  if (dryRun) {
    console.log('      [DRY RUN] Would commit and push workspace');
  } else {
    try {
      run(`git add pm-os-version.json`, { cwd: workspaceRoot, stdio: 'inherit' });
      run(`git commit -m "Release PM OS ${tag}"`, { cwd: workspaceRoot, stdio: 'inherit' });
      run(`git push`, { cwd: workspaceRoot, stdio: 'inherit' });
    } catch (e) {
      console.log('      Note: Could not push (may need manual push)');
    }
  }

  // Done
  console.log('\n' + '='.repeat(50));
  console.log(dryRun ? 'Dry run complete!' : 'Release complete!');
  console.log('='.repeat(50));

  if (!dryRun) {
    console.log(`\nGHE Release: ${gheReleaseUrl}`);
    console.log(`Download Page: ${downloadUrl}`);
    console.log('\nUsers will see update notification on next app launch.');
    console.log('\nRemember to commit CHANGELOG.md:');
    console.log(`  git add CHANGELOG.md && git commit -m "docs: changelog for ${tag}"`);
  }

  console.log('');
}

main().catch(err => {
  console.error('\nFailed:', err.message);
  process.exit(1);
});
