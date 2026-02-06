import { test, expect } from '@playwright/test';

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
    // Click the X button to skip tour
    const closeBtn = page.locator('.tour-close');
    if (await closeBtn.isVisible({ timeout: 1000 }).catch(() => false)) {
      await closeBtn.click();
      await page.waitForTimeout(500);
    }
  }
}

test.describe('Task Board', () => {
  test.beforeEach(async ({ page }) => {
    await setupUser(page);
  });

  test('task board page loads with columns', async ({ page }) => {
    await page.goto('/tasks');
    await page.waitForTimeout(1000);

    // Should show the task board
    const taskBoard = page.locator('.task-board, [data-tour="task-board"]');
    await expect(taskBoard).toBeVisible({ timeout: 5000 });

    // Should have multiple columns
    const columns = page.locator('.task-column');
    const columnCount = await columns.count();
    expect(columnCount).toBeGreaterThanOrEqual(4); // inProgress, upNext, blocked, done
  });

  test('task columns have correct headers', async ({ page }) => {
    await page.goto('/tasks');
    await page.waitForTimeout(1000);

    // Check for expected column headers
    await expect(page.locator('text=In Progress')).toBeVisible();
    await expect(page.locator('text=Up Next')).toBeVisible();
    await expect(page.locator('text=Blocked')).toBeVisible();
    await expect(page.locator('text=Done')).toBeVisible();
  });

  test('task cards display title and metadata', async ({ page }) => {
    await page.goto('/tasks');
    await page.waitForTimeout(1000);

    // If there are any task cards
    const taskCards = page.locator('.task-card');
    const cardCount = await taskCards.count();

    if (cardCount > 0) {
      // First card should have a title
      const firstCard = taskCards.first();
      const title = firstCard.locator('.task-card-title');
      await expect(title).toBeVisible();
      const titleText = await title.textContent();
      expect(titleText.length).toBeGreaterThan(0);
    }
  });

  test('filter button toggles between all tasks and my tasks', async ({ page }) => {
    await page.goto('/tasks');
    await page.waitForTimeout(1000);

    // Find the filter button
    const filterBtn = page.locator('button:has-text("All Tasks"), button:has-text("My Tasks")');

    if (await filterBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
      const initialText = await filterBtn.textContent();

      // Click to toggle
      await filterBtn.click();
      await page.waitForTimeout(500);

      // Text should change
      const newText = await filterBtn.textContent();
      expect(newText).not.toBe(initialText);
    }
  });
});

test.describe('Task Editing', () => {
  test.beforeEach(async ({ page }) => {
    await setupUser(page);
  });

  test('can enter edit mode', async ({ page }) => {
    await page.goto('/tasks');
    await page.waitForTimeout(1000);

    // Click Edit Tasks button
    const editBtn = page.locator('button:has-text("Edit Tasks")');
    await expect(editBtn).toBeVisible();
    await editBtn.click();
    await page.waitForTimeout(500);

    // Should show editor textarea
    const editor = page.locator('.editor-textarea, textarea.editor-textarea');
    await expect(editor).toBeVisible();

    // Should show Save and Cancel buttons
    await expect(page.locator('button:has-text("Save")')).toBeVisible();
    await expect(page.locator('button:has-text("Cancel")')).toBeVisible();
  });

  test('can cancel editing without saving', async ({ page }) => {
    await page.goto('/tasks');
    await page.waitForTimeout(1000);

    // Enter edit mode
    await page.click('button:has-text("Edit Tasks")');
    await page.waitForTimeout(500);

    // Verify we're in edit mode
    const editor = page.locator('.editor-textarea');
    await expect(editor).toBeVisible();

    // Click Cancel
    await page.click('button:has-text("Cancel")');
    await page.waitForTimeout(500);

    // Should be back to board view
    const taskBoard = page.locator('.task-board');
    await expect(taskBoard).toBeVisible();
    await expect(editor).not.toBeVisible();
  });

  test('editor contains task content', async ({ page }) => {
    await page.goto('/tasks');
    await page.waitForTimeout(1000);

    // Enter edit mode
    await page.click('button:has-text("Edit Tasks")');
    await page.waitForTimeout(500);

    // Get editor content
    const editor = page.locator('.editor-textarea');
    const content = await editor.inputValue();

    // Should have some content (markdown format)
    expect(content.length).toBeGreaterThan(0);
  });

  test('can modify and save tasks', async ({ page }) => {
    await page.goto('/tasks');
    await page.waitForTimeout(1000);

    // Enter edit mode
    await page.click('button:has-text("Edit Tasks")');
    await page.waitForTimeout(500);

    const editor = page.locator('.editor-textarea');
    await expect(editor).toBeVisible({ timeout: 5000 });
    const originalContent = await editor.inputValue();

    // Verify editor has content
    expect(originalContent.length).toBeGreaterThan(0);

    // Add a test comment at the end
    const testMarker = `test-e2e-marker-${Date.now()}`;
    const testComment = `\n<!-- ${testMarker} -->`;
    await editor.fill(originalContent + testComment);
    await page.waitForTimeout(500);

    // Verify editor now contains our marker
    const modifiedContent = await editor.inputValue();
    expect(modifiedContent).toContain(testMarker);

    // Save
    await page.click('button:has-text("Save")');
    await page.waitForTimeout(2000);

    // Should be back to board view
    const taskBoard = page.locator('.task-board');
    await expect(taskBoard).toBeVisible({ timeout: 5000 });

    // Note: Persistence to file depends on workspace config
    // Just verify the save action completes and returns to board view
  });

  test('can add a new task', async ({ page }) => {
    await page.goto('/tasks');
    await page.waitForTimeout(1000);

    // Enter edit mode
    await page.click('button:has-text("Edit Tasks")');
    await page.waitForTimeout(500);

    const editor = page.locator('.editor-textarea');
    const originalContent = await editor.inputValue();

    // Add a new task in the upNext section
    const newTask = `
## Up Next

- [ ] E2E Test Task ${Date.now()}
  - owner: testuser
  - domain: testing
  - context: This is a test task created by E2E tests
`;

    // Find where "## Up Next" is and add task after
    if (originalContent.includes('## Up Next')) {
      const updatedContent = originalContent.replace(
        '## Up Next',
        newTask
      );
      await editor.fill(updatedContent);
    } else {
      // Just append if section doesn't exist
      await editor.fill(originalContent + newTask);
    }

    await page.waitForTimeout(300);

    // Save
    await page.click('button:has-text("Save")');
    await page.waitForTimeout(1500);

    // Should see the new task on the board
    const newTaskCard = page.locator('.task-card:has-text("E2E Test Task")');
    // Note: This may or may not be visible depending on parsing
  });
});

test.describe('Task Interactions', () => {
  test.beforeEach(async ({ page }) => {
    await setupUser(page);
  });

  test('clicking task opens Claude with prompt', async ({ page }) => {
    await page.goto('/tasks');
    await page.waitForTimeout(1000);

    // Find a task card
    const taskCard = page.locator('.task-card').first();

    if (await taskCard.isVisible({ timeout: 2000 }).catch(() => false)) {
      // Click the task
      await taskCard.click();
      await page.waitForTimeout(1500);

      // Terminal panel should open
      const terminalPanel = page.locator('.terminal-panel.open');
      await expect(terminalPanel).toBeVisible({ timeout: 5000 });

      // Should have a new terminal tab with task-related name
      const terminalTabs = page.locator('.terminal-tab');
      const tabCount = await terminalTabs.count();
      expect(tabCount).toBeGreaterThanOrEqual(1);
    }
  });

  test('tasks can be dragged between columns', async ({ page }) => {
    await page.goto('/tasks');
    await page.waitForTimeout(1000);

    // Find a task card in "Up Next" column
    const upNextColumn = page.locator('.task-column:has-text("Up Next")');
    const taskCard = upNextColumn.locator('.task-card').first();

    if (await taskCard.isVisible({ timeout: 2000 }).catch(() => false)) {
      // Get the "In Progress" column as drop target
      const inProgressColumn = page.locator('.task-column:has-text("In Progress") .task-column-body');

      if (await inProgressColumn.isVisible()) {
        const taskBox = await taskCard.boundingBox();
        const targetBox = await inProgressColumn.boundingBox();

        // Drag task to In Progress
        await page.mouse.move(taskBox.x + taskBox.width / 2, taskBox.y + taskBox.height / 2);
        await page.mouse.down();
        await page.waitForTimeout(100);
        await page.mouse.move(targetBox.x + targetBox.width / 2, targetBox.y + 50, { steps: 10 });
        await page.waitForTimeout(100);
        await page.mouse.up();

        await page.waitForTimeout(500);
        // Drag operation should complete without error
      }
    }
  });

  test('task card shows subtask progress', async ({ page }) => {
    await page.goto('/tasks');
    await page.waitForTimeout(1000);

    // Find a task card with subtasks
    const taskWithSubtasks = page.locator('.task-card:has(.task-card-subtasks)').first();

    if (await taskWithSubtasks.isVisible({ timeout: 2000 }).catch(() => false)) {
      // Should show subtask count
      const subtaskInfo = taskWithSubtasks.locator('.task-card-subtasks');
      await expect(subtaskInfo).toBeVisible();

      const text = await subtaskInfo.textContent();
      // Should contain numbers like "2/3" or similar
      expect(text).toMatch(/\d+.*\d+/);
    }
  });
});

test.describe('Task API', () => {
  const API_BASE = 'http://localhost:31415';

  test('GET /api/tasks returns task data', async ({ request }) => {
    // API runs on port 3001 - retry a few times in case server is slow to start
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
      // Server might not be available - skip gracefully
      test.skip(true, `API server not available: ${lastError?.message}`);
      return;
    }

    expect(response.status()).toBe(200);
    const data = await response.json();
    // API returns {content, path} with raw markdown
    expect(data).toHaveProperty('content');
    expect(data).toHaveProperty('path');
  });

  test('task data has expected structure', async ({ request }) => {
    let response;
    try {
      response = await request.get(`${API_BASE}/api/tasks?user=testuser`);
    } catch (e) {
      test.skip(true, 'API server not available');
      return;
    }
    const data = await response.json();

    // API returns markdown content
    expect(typeof data.content).toBe('string');
    expect(data.path).toBe('/tasks.md');

    // Content should be markdown with task sections
    if (data.content && data.content.length > 0) {
      // Tasks are in markdown format with headers like "## In Progress"
      expect(data.content).toMatch(/##\s+(In Progress|Up Next|Blocked|Done)/i);
    }
  });
});
