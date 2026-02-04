import { test, expect } from '@playwright/test';

// Configure video recording for demos
test.use({
  video: {
    mode: 'on',
    size: { width: 1280, height: 720 }
  },
  viewport: { width: 1280, height: 720 },
  launchOptions: {
    slowMo: 250,
  }
});

test.setTimeout(90000);

// Helper to bypass setup wizard and onboarding tour
async function setupUser(page) {
  await page.goto('/');
  const setupWizard = page.locator('text=Welcome to Product OS');
  if (await setupWizard.isVisible({ timeout: 3000 }).catch(() => false)) {
    await page.fill('input[type="text"], input', 'demo-user');
    await page.waitForTimeout(500);
    await page.click('button:has-text("Continue")');
    await page.waitForTimeout(1500);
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

test('Task to Terminal Demo', async ({ page }) => {
  await setupUser(page);

  // Go to Tasks page
  await page.goto('/tasks');
  await page.waitForTimeout(2000);

  // Look for a task card to click
  const taskCard = page.locator('.task-card, .task-item, [class*="task-card"], .kanban-card').first();
  const hasTask = await taskCard.isVisible({ timeout: 3000 }).catch(() => false);

  if (hasTask) {
    // Hover over the task
    await taskCard.hover();
    await page.waitForTimeout(1000);

    // Click the task
    await taskCard.click();
    await page.waitForTimeout(2000);
  } else {
    // If no tasks, just show the empty state
    await page.waitForTimeout(1500);
  }

  // Navigate to Terminal
  await page.goto('/terminal');
  await page.waitForTimeout(2000);

  // Find the terminal input or textarea
  const terminalInput = page.locator('textarea, input[type="text"], .terminal-input, .xterm-helper-textarea').first();
  const hasInput = await terminalInput.isVisible({ timeout: 3000 }).catch(() => false);

  if (hasInput) {
    // Click to focus
    await terminalInput.click();
    await page.waitForTimeout(500);

    // Type a prompt
    await terminalInput.fill('What are my active bets and their current status?');
    await page.waitForTimeout(1500);

    // Try to find and click a submit button
    const submitBtn = page.locator('button:has-text("Send"), button:has-text("Submit"), button[type="submit"], .send-button').first();
    const hasSubmit = await submitBtn.isVisible({ timeout: 2000 }).catch(() => false);

    if (hasSubmit) {
      await submitBtn.click();
      await page.waitForTimeout(3000);
    } else {
      // Try pressing Enter
      await terminalInput.press('Enter');
      await page.waitForTimeout(3000);
    }
  } else {
    // Try interacting with xterm terminal
    const terminal = page.locator('.xterm, .terminal-container, [class*="terminal"]').first();
    if (await terminal.isVisible({ timeout: 2000 }).catch(() => false)) {
      await terminal.click();
      await page.waitForTimeout(500);

      // Type directly
      await page.keyboard.type('What are my active bets?', { delay: 50 });
      await page.waitForTimeout(1000);
      await page.keyboard.press('Enter');
      await page.waitForTimeout(3000);
    }
  }

  // Show any response
  await page.waitForTimeout(2000);
});
