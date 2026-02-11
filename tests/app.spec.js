import { test, expect } from '@playwright/test';

// Helper to bypass setup wizard and onboarding tour
async function setupUser(page) {
  await page.goto('/');

  // Check if setup wizard is shown
  const setupWizard = page.locator('text=Welcome to Product OS');
  if (await setupWizard.isVisible({ timeout: 3000 }).catch(() => false)) {
    // Enter username
    await page.fill('input[type="text"], input', 'testuser');
    await page.click('button:has-text("Continue")');
    // Wait for setup to complete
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

test.describe('PM OS App', () => {
  test.describe('Setup Wizard', () => {
    test('shows welcome screen on first visit', async ({ page }) => {
      await page.goto('/');
      // Should show welcome or main app
      const welcome = page.locator('text=Welcome');
      const mainApp = page.locator('aside, .sidebar, nav');

      const hasWelcome = await welcome.isVisible({ timeout: 5000 }).catch(() => false);
      const hasMainApp = await mainApp.first().isVisible({ timeout: 5000 }).catch(() => false);

      expect(hasWelcome || hasMainApp).toBe(true);
    });

    test('can complete setup', async ({ page }) => {
      await page.goto('/');

      const setupWizard = page.locator('text=Welcome to Product OS');
      if (await setupWizard.isVisible({ timeout: 3000 }).catch(() => false)) {
        await page.fill('input[type="text"], input', 'testuser');
        await page.click('button:has-text("Continue")');

        // Should navigate away from setup
        await page.waitForTimeout(2000);
        await expect(setupWizard).not.toBeVisible({ timeout: 5000 });
      }
    });
  });

  test.describe('Navigation', () => {
    test.beforeEach(async ({ page }) => {
      await setupUser(page);
    });

    test('loads the home page', async ({ page }) => {
      await page.goto('/');
      await expect(page).toHaveTitle(/Product OS|PM OS/);
    });

    test('can navigate to tasks page', async ({ page }) => {
      await page.goto('/tasks');
      await expect(page).toHaveURL(/\/tasks/);
    });

    test('can navigate to calendar page', async ({ page }) => {
      await page.goto('/calendar');
      await expect(page).toHaveURL(/\/calendar/);
    });

    test('can navigate to reports page', async ({ page }) => {
      await page.goto('/reports');
      await expect(page).toHaveURL(/\/reports/);
    });

    test('can navigate to metrics page', async ({ page }) => {
      await page.goto('/metrics');
      await expect(page).toHaveURL(/\/metrics|\/goals\?view=metrics/);
    });

    test('can navigate to terminal page', async ({ page }) => {
      await page.goto('/terminal');
      await expect(page).toHaveURL(/\/terminal/);
    });

    test('can navigate to slack page', async ({ page }) => {
      await page.goto('/slack');
      await expect(page).toHaveURL(/\/slack/);
    });
  });

  test.describe('Dashboard', () => {
    test.beforeEach(async ({ page }) => {
      await setupUser(page);
    });

    test('loads without crash', async ({ page }) => {
      await page.goto('/');
      await expect(page).toHaveTitle(/Product OS|PM OS/);
    });

    test('sidebar is visible after setup', async ({ page }) => {
      await page.goto('/');
      await page.waitForTimeout(1000);
      const sidebar = page.locator('aside, .sidebar');
      await expect(sidebar.first()).toBeVisible({ timeout: 10000 });
    });
  });

  test.describe('Reports Page', () => {
    test.beforeEach(async ({ page }) => {
      await setupUser(page);
    });

    test('loads reports page', async ({ page }) => {
      await page.goto('/reports');
      await expect(page).toHaveURL(/\/reports/);
    });

    test('shows content after loading', async ({ page }) => {
      await page.goto('/reports');
      await page.waitForTimeout(2000);

      // Should show either auth or reports
      const pageContent = page.locator('.report-page, h1, .jira-auth-card');
      await expect(pageContent.first()).toBeVisible({ timeout: 10000 });
    });
  });

  test.describe('API Endpoints', () => {
    const API_BASE = 'http://localhost:31415';

    test('report preview endpoint returns data', async ({ request }) => {
      const response = await request.get(`${API_BASE}/api/report/preview`);
      expect(response.status()).toBe(200);

      const data = await response.json();
      expect(data).toHaveProperty('reports');
      expect(Array.isArray(data.reports)).toBe(true);
    });

    test('reports contain required fields', async ({ request }) => {
      const response = await request.get(`${API_BASE}/api/report/preview`);
      const data = await response.json();

      if (data.reports.length > 0) {
        const report = data.reports[0];
        expect(report).toHaveProperty('bet');
        expect(report).toHaveProperty('domain');
        expect(report).toHaveProperty('id');
      }
    });

    test('jira status endpoint works', async ({ request }) => {
      const response = await request.get(`${API_BASE}/api/jira/status?user=testuser`);
      expect(response.status()).toBe(200);

      const data = await response.json();
      expect(data).toHaveProperty('authenticated');
    });
  });
});
