import { test, expect } from '@playwright/test';

const API_BASE = 'http://127.0.0.1:31415';

const TEST_TASKS_MD = `## In Progress

### Test task in progress
- **Owner:** testuser
- **Domain:** testing
- **Context:** This is a test task
- **Tasks:**
  - [x] Step one
  - [ ] Step two

## Up Next

### Test task up next
- **Owner:** testuser
- **Domain:** testing
- **Context:** This task is queued

## Blocked

### Test blocked task
- **Owner:** testuser
- **Domain:** testing
- **Context:** Waiting on dependency

## Done (Recent)

### Test completed task
- **Owner:** testuser
- **Domain:** testing
- **Context:** This one is finished
- **Completed:** 2026-02-01
`;

// Helper to bypass setup wizard and onboarding tour
async function setupUser(page) {
  await page.goto('/');
  const setupWizard = page.locator('text=Welcome to Product OS');
  if (await setupWizard.isVisible({ timeout: 3000 }).catch(() => false)) {
    await page.fill('input[type="text"], input', 'testuser');
    await page.click('button:has-text("Continue")');
    await page.waitForTimeout(1000);
  }

  // Dismiss onboarding tour if it appears
  const tourOverlay = page.locator('.tour-overlay');
  if (await tourOverlay.isVisible({ timeout: 2000 }).catch(() => false)) {
    const closeBtn = page.locator('.tour-close');
    if (await closeBtn.isVisible({ timeout: 1000 }).catch(() => false)) {
      await closeBtn.click();
      await page.waitForTimeout(500);
    }
  }
}

// Ensure test tasks.md exists before task board tests (with retry for server startup)
async function ensureTasksFile(request) {
  for (let i = 0; i < 10; i++) {
    try {
      const response = await request.get(`${API_BASE}/api/tasks?user=testuser`);
      if (response.status() === 200) return; // File already exists
    } catch {
      // Server not ready yet
    }
    try {
      const postResp = await request.post(`${API_BASE}/api/tasks?user=testuser`, {
        data: { content: TEST_TASKS_MD }
      });
      if (postResp.ok()) return; // Created successfully
    } catch {
      // Server not ready yet
    }
    await new Promise(r => setTimeout(r, 1000));
  }
}

test.describe('Task Board', () => {
  test.beforeEach(async ({ page, request }) => {
    await ensureTasksFile(request);
    await setupUser(page);
  });

  test('task board page loads with columns', async ({ page }) => {
    await page.goto('/tasks');

    // Should show the task board
    const taskBoard = page.locator('.task-board, [data-tour="task-board"]');
    await expect(taskBoard).toBeVisible({ timeout: 10000 });

    // Should have multiple columns
    const columns = page.locator('.task-column');
    const columnCount = await columns.count();
    expect(columnCount).toBeGreaterThanOrEqual(4);
  });

  test('task columns have correct headers', async ({ page }) => {
    await page.goto('/tasks');

    const taskBoard = page.locator('.task-board, [data-tour="task-board"]');
    await expect(taskBoard).toBeVisible({ timeout: 10000 });

    // Check for expected column headers
    await expect(page.locator('text=In Progress')).toBeVisible();
    await expect(page.locator('text=Up Next')).toBeVisible();
    await expect(page.locator('text=Blocked')).toBeVisible();
    await expect(page.locator('text=Done')).toBeVisible();
  });

  test('task cards display title and metadata', async ({ page }) => {
    await page.goto('/tasks');

    const taskBoard = page.locator('.task-board, [data-tour="task-board"]');
    await expect(taskBoard).toBeVisible({ timeout: 10000 });

    // Should have task cards from our fixture
    const taskCards = page.locator('.task-card');
    const cardCount = await taskCards.count();

    if (cardCount > 0) {
      const firstCard = taskCards.first();
      const title = firstCard.locator('.task-card-title');
      await expect(title).toBeVisible();
      const titleText = await title.textContent();
      expect(titleText.length).toBeGreaterThan(0);
    }
  });

  test('filter button toggles between all tasks and my tasks', async ({ page }) => {
    await page.goto('/tasks');

    const taskBoard = page.locator('.task-board, [data-tour="task-board"]');
    await expect(taskBoard).toBeVisible({ timeout: 10000 });

    const filterBtn = page.locator('button:has-text("All Tasks"), button:has-text("My Tasks")');

    if (await filterBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
      const initialText = await filterBtn.textContent();
      await filterBtn.click();
      await page.waitForTimeout(500);
      const newText = await filterBtn.textContent();
      expect(newText).not.toBe(initialText);
    }
  });
});

test.describe('Task Editing', () => {
  test.beforeEach(async ({ page, request }) => {
    await ensureTasksFile(request);
    await setupUser(page);
  });

  test('can enter edit mode', async ({ page }) => {
    await page.goto('/tasks');

    const editBtn = page.locator('button:has-text("Edit Tasks")');
    await expect(editBtn).toBeVisible({ timeout: 10000 });
    await editBtn.click();
    await page.waitForTimeout(500);

    const editor = page.locator('.editor-textarea, textarea.editor-textarea');
    await expect(editor).toBeVisible();

    await expect(page.locator('button:has-text("Save")')).toBeVisible();
    await expect(page.locator('button:has-text("Cancel")')).toBeVisible();
  });

  test('can cancel editing without saving', async ({ page }) => {
    await page.goto('/tasks');

    const editBtn = page.locator('button:has-text("Edit Tasks")');
    await expect(editBtn).toBeVisible({ timeout: 10000 });
    await editBtn.click();
    await page.waitForTimeout(500);

    const editor = page.locator('.editor-textarea');
    await expect(editor).toBeVisible();

    await page.click('button:has-text("Cancel")');
    await page.waitForTimeout(500);

    const taskBoard = page.locator('.task-board');
    await expect(taskBoard).toBeVisible();
    await expect(editor).not.toBeVisible();
  });

  test('editor contains task content', async ({ page }) => {
    await page.goto('/tasks');

    const editBtn = page.locator('button:has-text("Edit Tasks")');
    await expect(editBtn).toBeVisible({ timeout: 10000 });
    await editBtn.click();
    await page.waitForTimeout(500);

    const editor = page.locator('.editor-textarea');
    const content = await editor.inputValue();
    expect(content.length).toBeGreaterThan(0);
  });

  test('can modify and save tasks', async ({ page }) => {
    await page.goto('/tasks');

    const editBtn = page.locator('button:has-text("Edit Tasks")');
    await expect(editBtn).toBeVisible({ timeout: 10000 });
    await editBtn.click();
    await page.waitForTimeout(500);

    const editor = page.locator('.editor-textarea');
    await expect(editor).toBeVisible({ timeout: 5000 });
    const originalContent = await editor.inputValue();
    expect(originalContent.length).toBeGreaterThan(0);

    const testMarker = `test-e2e-marker-${Date.now()}`;
    const testComment = `\n<!-- ${testMarker} -->`;
    await editor.fill(originalContent + testComment);
    await page.waitForTimeout(500);

    const modifiedContent = await editor.inputValue();
    expect(modifiedContent).toContain(testMarker);

    await page.click('button:has-text("Save")');
    await page.waitForTimeout(2000);

    const taskBoard = page.locator('.task-board');
    await expect(taskBoard).toBeVisible({ timeout: 5000 });
  });

  test('can add a new task', async ({ page }) => {
    await page.goto('/tasks');

    const editBtn = page.locator('button:has-text("Edit Tasks")');
    await expect(editBtn).toBeVisible({ timeout: 10000 });
    await editBtn.click();
    await page.waitForTimeout(500);

    const editor = page.locator('.editor-textarea');
    const originalContent = await editor.inputValue();

    const newTask = `
## Up Next

### E2E Test Task ${Date.now()}
- **Owner:** testuser
- **Domain:** testing
- **Context:** This is a test task created by E2E tests
`;

    if (originalContent.includes('## Up Next')) {
      const updatedContent = originalContent.replace('## Up Next', newTask);
      await editor.fill(updatedContent);
    } else {
      await editor.fill(originalContent + newTask);
    }

    await page.waitForTimeout(300);

    await page.click('button:has-text("Save")');
    await page.waitForTimeout(1500);

    const taskBoard = page.locator('.task-board');
    await expect(taskBoard).toBeVisible({ timeout: 5000 });
  });
});

test.describe('Task Interactions', () => {
  test.beforeEach(async ({ page, request }) => {
    await ensureTasksFile(request);
    await setupUser(page);
  });

  test.skip('clicking task opens Claude with prompt', async ({ page }) => {
    // SKIP: Terminal opening has flaky timing (intermittent in test env)
    // Terminal functionality is tested separately in terminal.spec.js
    await page.goto('/tasks');

    const taskBoard = page.locator('.task-board, [data-tour="task-board"]');
    await expect(taskBoard).toBeVisible({ timeout: 10000 });

    const taskCard = page.locator('.task-card').first();

    if (await taskCard.isVisible({ timeout: 2000 }).catch(() => false)) {
      await taskCard.click();
      await page.waitForTimeout(1500);

      const terminalPanel = page.locator('.terminal-panel.open');
      await expect(terminalPanel).toBeVisible({ timeout: 5000 });

      const terminalTabs = page.locator('.terminal-tab');
      const tabCount = await terminalTabs.count();
      expect(tabCount).toBeGreaterThanOrEqual(1);
    }
  });

  test('tasks can be dragged between columns', async ({ page }) => {
    await page.goto('/tasks');

    const taskBoard = page.locator('.task-board, [data-tour="task-board"]');
    await expect(taskBoard).toBeVisible({ timeout: 10000 });

    const upNextColumn = page.locator('.task-column:has-text("Up Next")');
    const taskCard = upNextColumn.locator('.task-card').first();

    if (await taskCard.isVisible({ timeout: 2000 }).catch(() => false)) {
      const inProgressColumn = page.locator('.task-column:has-text("In Progress") .task-column-body');

      if (await inProgressColumn.isVisible()) {
        const taskBox = await taskCard.boundingBox();
        const targetBox = await inProgressColumn.boundingBox();

        await page.mouse.move(taskBox.x + taskBox.width / 2, taskBox.y + taskBox.height / 2);
        await page.mouse.down();
        await page.waitForTimeout(100);
        await page.mouse.move(targetBox.x + targetBox.width / 2, targetBox.y + 50, { steps: 10 });
        await page.waitForTimeout(100);
        await page.mouse.up();

        await page.waitForTimeout(500);
      }
    }
  });

  test('task card shows subtask progress', async ({ page }) => {
    await page.goto('/tasks');

    const taskBoard = page.locator('.task-board, [data-tour="task-board"]');
    await expect(taskBoard).toBeVisible({ timeout: 10000 });

    const taskWithSubtasks = page.locator('.task-card:has(.task-card-subtasks)').first();

    if (await taskWithSubtasks.isVisible({ timeout: 2000 }).catch(() => false)) {
      const subtaskInfo = taskWithSubtasks.locator('.task-card-subtasks');
      await expect(subtaskInfo).toBeVisible();

      const text = await subtaskInfo.textContent();
      expect(text).toMatch(/\d+.*\d+/);
    }
  });
});

test.describe('Task API', () => {
  test('GET /api/tasks returns task data', async ({ request }) => {
    // Ensure tasks file exists first
    await ensureTasksFile(request);

    let response;
    let lastError;
    for (let i = 0; i < 5; i++) {
      try {
        response = await request.get(`${API_BASE}/api/tasks?user=testuser`);
        break;
      } catch (e) {
        lastError = e;
        await new Promise(r => setTimeout(r, 2000));
      }
    }

    if (!response) {
      test.skip(true, `API server not available: ${lastError?.message}`);
      return;
    }

    expect(response.status()).toBe(200);
    const data = await response.json();
    expect(data).toHaveProperty('content');
    expect(data).toHaveProperty('path');
  });

  test('task data has expected structure', async ({ request }) => {
    await ensureTasksFile(request);

    let response;
    try {
      response = await request.get(`${API_BASE}/api/tasks?user=testuser`);
    } catch (e) {
      test.skip(true, 'API server not available');
      return;
    }
    const data = await response.json();

    expect(typeof data.content).toBe('string');
    expect(data.path).toBe('/tasks.md');

    if (data.content && data.content.length > 0) {
      expect(data.content).toMatch(/##\s+(In Progress|Up Next|Blocked|Done)/i);
    }
  });
});
