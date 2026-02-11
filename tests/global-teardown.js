import { rm } from 'fs/promises';
import path from 'path';

const TEST_WORKSPACE = path.resolve(process.cwd(), 'tests', '.test-workspace');

export default async function globalTeardown() {
  try {
    await rm(TEST_WORKSPACE, { recursive: true, force: true });
  } catch {
    // Best-effort cleanup
  }
}
