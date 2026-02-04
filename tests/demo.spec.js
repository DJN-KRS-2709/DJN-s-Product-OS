import { test, expect } from '@playwright/test';

// Configure video recording for demos
test.use({
  video: {
    mode: 'on',
    size: { width: 1280, height: 720 }
  },
  viewport: { width: 1280, height: 720 },
  launchOptions: {
    slowMo: 200, // Slow down actions for better visibility
  }
});

// Longer timeout for demo tests
test.setTimeout(60000);

test.describe('PM OS Demo', () => {
  test('Setup and Navigation Tour', async ({ page }) => {
    // Start at home
    await page.goto('/');
    await page.waitForTimeout(1000);

    // Check if setup wizard appears
    const setupWizard = page.locator('text=Welcome to Product OS');
    if (await setupWizard.isVisible({ timeout: 3000 }).catch(() => false)) {
      // Show the welcome screen
      await page.waitForTimeout(1500);

      // Enter username
      await page.fill('input[type="text"], input', 'demo-user');
      await page.waitForTimeout(800);

      // Click continue
      await page.click('button:has-text("Continue")');
      await page.waitForTimeout(1500);

      // Dismiss onboarding tour if it appears
      const tourClose = page.locator('.tour-close');
      if (await tourClose.isVisible({ timeout: 2000 }).catch(() => false)) {
        await tourClose.click();
        await page.waitForTimeout(500);
      }
    }

    // Dashboard tour
    await page.goto('/');
    await page.waitForTimeout(1500);

    // Navigate to Tasks
    await page.goto('/tasks');
    await page.waitForTimeout(1500);

    // Navigate to Calendar
    await page.goto('/calendar');
    await page.waitForTimeout(1500);

    // Navigate to Reports
    await page.goto('/reports');
    await page.waitForTimeout(1500);

    // Navigate to Metrics
    await page.goto('/metrics');
    await page.waitForTimeout(1500);

    // Navigate to Terminal (AI chat)
    await page.goto('/terminal');
    await page.waitForTimeout(1500);

    // Back to Dashboard
    await page.goto('/');
    await page.waitForTimeout(1000);
  });

  test('Reports Page Demo', async ({ page }) => {
    // Setup user first
    await page.goto('/');
    const setupWizard = page.locator('text=Welcome to Product OS');
    if (await setupWizard.isVisible({ timeout: 3000 }).catch(() => false)) {
      await page.fill('input[type="text"], input', 'demo-user');
      await page.click('button:has-text("Continue")');
      await page.waitForTimeout(1500);
    }

    // Dismiss onboarding tour if it appears
    const tourClose = page.locator('.tour-close');
    if (await tourClose.isVisible({ timeout: 2000 }).catch(() => false)) {
      await tourClose.click();
      await page.waitForTimeout(500);
    }

    // Go to Reports
    await page.goto('/reports');
    await page.waitForTimeout(2000);

    // Wait for content to load
    await page.waitForTimeout(3000);

    // Scroll down to show more content
    await page.evaluate(() => window.scrollBy(0, 300));
    await page.waitForTimeout(2000);

    // Scroll back up
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(1500);
  });

  test('Metrics Dashboard Demo', async ({ page }) => {
    // Setup user first
    await page.goto('/');
    const setupWizard = page.locator('text=Welcome to Product OS');
    if (await setupWizard.isVisible({ timeout: 3000 }).catch(() => false)) {
      await page.fill('input[type="text"], input', 'demo-user');
      await page.click('button:has-text("Continue")');
      await page.waitForTimeout(1500);
    }

    // Dismiss onboarding tour if it appears
    const tourClose = page.locator('.tour-close');
    if (await tourClose.isVisible({ timeout: 2000 }).catch(() => false)) {
      await tourClose.click();
      await page.waitForTimeout(500);
    }

    // Go to Metrics
    await page.goto('/metrics');
    await page.waitForTimeout(2000);

    // Wait for charts to render
    await page.waitForTimeout(3000);

    // Scroll to show more metrics
    await page.evaluate(() => window.scrollBy(0, 400));
    await page.waitForTimeout(2000);

    // Scroll more
    await page.evaluate(() => window.scrollBy(0, 400));
    await page.waitForTimeout(2000);

    // Back to top
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(1500);
  });

  test('Task Board Demo', async ({ page }) => {
    // Setup user first
    await page.goto('/');
    const setupWizard = page.locator('text=Welcome to Product OS');
    if (await setupWizard.isVisible({ timeout: 3000 }).catch(() => false)) {
      await page.fill('input[type="text"], input', 'demo-user');
      await page.click('button:has-text("Continue")');
      await page.waitForTimeout(1500);
    }

    // Dismiss onboarding tour if it appears
    const tourClose = page.locator('.tour-close');
    if (await tourClose.isVisible({ timeout: 2000 }).catch(() => false)) {
      await tourClose.click();
      await page.waitForTimeout(500);
    }

    // Go to Tasks
    await page.goto('/tasks');
    await page.waitForTimeout(2000);

    // Show the task board
    await page.waitForTimeout(3000);

    // Hover over some tasks if they exist
    const taskCards = page.locator('.task-card, .task-item, [class*="task"]');
    const count = await taskCards.count();
    if (count > 0) {
      await taskCards.first().hover();
      await page.waitForTimeout(1000);
    }

    await page.waitForTimeout(1500);
  });
});
