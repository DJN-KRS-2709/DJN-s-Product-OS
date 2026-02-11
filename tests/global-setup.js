import { mkdir } from 'fs/promises';
import path from 'path';
import { execSync } from 'child_process';

const TEST_WORKSPACE = path.resolve(process.cwd(), 'tests', '.test-workspace');

export default async function globalSetup() {
  // Create an isolated temporary workspace for tests so they don't
  // modify the real workspace repo.
  await mkdir(path.join(TEST_WORKSPACE, 'domains'), { recursive: true });
  await mkdir(path.join(TEST_WORKSPACE, '00_strategy'), { recursive: true });

  // Initialize a git repo so the server's git sync doesn't error
  try {
    execSync('git init && git add -A && git commit --allow-empty -m "test workspace"', {
      cwd: TEST_WORKSPACE,
      stdio: 'ignore',
    });
  } catch {
    // Already initialized or git not available
  }
}
