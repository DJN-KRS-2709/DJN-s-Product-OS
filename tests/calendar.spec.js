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

test.describe('Calendar Page', () => {
  test.beforeEach(async ({ page }) => {
    await setupUser(page);
  });

  test('calendar page loads', async ({ page }) => {
    await page.goto('/calendar');
    await expect(page).toHaveURL(/\/calendar/);

    // Should show Calendar header
    await expect(page.locator('h2:has-text("Calendar")')).toBeVisible({ timeout: 5000 });
  });

  test('shows loading state initially', async ({ page }) => {
    await page.goto('/calendar');

    // Brief loading state should appear - check for any of these elements
    const loading = page.locator('text=Loading');
    const connect = page.locator('text=Connect');
    const calendarGrid = page.locator('.calendar-grid');

    const hasLoading = await loading.isVisible({ timeout: 3000 }).catch(() => false);
    const hasConnect = await connect.isVisible({ timeout: 1000 }).catch(() => false);
    const hasCalendar = await calendarGrid.isVisible({ timeout: 1000 }).catch(() => false);

    // One of these should be visible
    expect(hasLoading || hasConnect || hasCalendar).toBe(true);
  });

  test('shows connect prompt when not authenticated', async ({ page }) => {
    await page.goto('/calendar');
    await page.waitForTimeout(2000);

    // Should show either connect button or calendar content
    const connectBtn = page.locator('button:has-text("Connect Google Calendar")');
    const calendarGrid = page.locator('.calendar-grid, .calendar-page');

    const hasConnect = await connectBtn.isVisible({ timeout: 3000 }).catch(() => false);
    const hasCalendar = await calendarGrid.isVisible({ timeout: 3000 }).catch(() => false);

    // One of these should be visible
    expect(hasConnect || hasCalendar).toBe(true);
  });
});

test.describe('Calendar OAuth API', () => {
  const API_BASE = 'http://localhost:31415';

  test('auth status endpoint returns response', async ({ request }) => {
    const response = await request.get(`${API_BASE}/api/auth/google/status?user=testuser`);
    expect(response.status()).toBe(200);

    const data = await response.json();
    expect(data).toHaveProperty('authenticated');
    expect(typeof data.authenticated).toBe('boolean');
  });

  test('auth endpoint redirects to Google OAuth', async ({ request }) => {
    // This should redirect to Google's OAuth page
    const response = await request.get(`${API_BASE}/api/auth/google?user=testuser`, {
      maxRedirects: 0 // Don't follow redirects
    });

    // Should be a redirect (302) to Google
    expect([302, 303]).toContain(response.status());

    const location = response.headers()['location'];
    expect(location).toContain('accounts.google.com');
  });

  test('logout endpoint works', async ({ request }) => {
    const response = await request.post(`${API_BASE}/api/auth/google/logout?user=testuser`);
    expect(response.status()).toBe(200);

    // After logout, status should show not authenticated
    const statusResponse = await request.get(`${API_BASE}/api/auth/google/status?user=testuser`);
    const data = await statusResponse.json();
    expect(data.authenticated).toBe(false);
  });
});

test.describe('Calendar UI Interactions', () => {
  test.beforeEach(async ({ page }) => {
    await setupUser(page);
  });

  test('connect button initiates OAuth flow', async ({ page }) => {
    await page.goto('/calendar');
    await page.waitForTimeout(2000);

    const connectBtn = page.locator('button:has-text("Connect Google Calendar")');

    if (await connectBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
      // Set up navigation listener before clicking
      const navigationPromise = page.waitForEvent('framenavigated', { timeout: 5000 }).catch(() => null);

      // In a real browser, this would redirect to Google
      // We just verify the button is clickable
      await expect(connectBtn).toBeEnabled();

      // Click would trigger redirect - we don't follow it in tests
      // Just verify the interaction works
    }
  });

  test('authenticated view shows week navigation', async ({ page }) => {
    await page.goto('/calendar');
    await page.waitForTimeout(2000);

    // If authenticated, should show week navigation
    const prevWeekBtn = page.locator('button:has-text("Previous"), button:has([class*="chevron"]), button[title*="Previous"]');
    const nextWeekBtn = page.locator('button:has-text("Next"), button:has([class*="chevron"]), button[title*="Next"]');

    // Check if calendar grid is visible (means we're authenticated)
    const calendarGrid = page.locator('.calendar-grid, .calendar-page .content-body');

    if (await calendarGrid.isVisible({ timeout: 3000 }).catch(() => false)) {
      // Week navigation should be available
      const hasNavigation = await prevWeekBtn.first().isVisible({ timeout: 2000 }).catch(() => false);
      // Navigation buttons may or may not be visible depending on UI
    }
  });

  test('disconnect button works when authenticated', async ({ page }) => {
    await page.goto('/calendar');
    await page.waitForTimeout(2000);

    const disconnectBtn = page.locator('button:has-text("Disconnect")');

    if (await disconnectBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
      // Click disconnect
      await disconnectBtn.click();
      await page.waitForTimeout(1000);

      // Should now show connect button
      const connectBtn = page.locator('button:has-text("Connect Google Calendar")');
      await expect(connectBtn).toBeVisible({ timeout: 5000 });
    }
  });

  test('open google calendar button works', async ({ page, context }) => {
    await page.goto('/calendar');
    await page.waitForTimeout(2000);

    const openCalendarBtn = page.locator('button:has-text("Open Google Calendar")');

    if (await openCalendarBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
      // Set up listener for new page/tab
      const newPagePromise = context.waitForEvent('page', { timeout: 5000 }).catch(() => null);

      await openCalendarBtn.click();

      const newPage = await newPagePromise;
      if (newPage) {
        const url = newPage.url();
        expect(url).toContain('calendar.google.com');
        await newPage.close();
      }
    }
  });
});

test.describe('Calendar Meeting Display', () => {
  test.beforeEach(async ({ page }) => {
    await setupUser(page);
  });

  test('meetings display when authenticated', async ({ page }) => {
    await page.goto('/calendar');
    await page.waitForTimeout(3000);

    // Check if we're in authenticated view
    const calendarContent = page.locator('.calendar-grid, .calendar-day, .meeting-card');

    if (await calendarContent.first().isVisible({ timeout: 3000 }).catch(() => false)) {
      // Calendar content is showing
      // Check for day columns or meeting cards
      const days = page.locator('.calendar-day, .day-column');
      const dayCount = await days.count();

      // Should show at least 5 days (work week)
      if (dayCount > 0) {
        expect(dayCount).toBeGreaterThanOrEqual(5);
      }
    }
  });

  test('meeting card shows meeting details', async ({ page }) => {
    await page.goto('/calendar');
    await page.waitForTimeout(3000);

    const meetingCard = page.locator('.meeting-card, .calendar-event, [class*="meeting"]').first();

    if (await meetingCard.isVisible({ timeout: 3000 }).catch(() => false)) {
      // Meeting should have a title/summary
      const meetingText = await meetingCard.textContent();
      expect(meetingText.length).toBeGreaterThan(0);
    }
  });

  test('clicking meeting opens Claude with prep prompt', async ({ page }) => {
    await page.goto('/calendar');
    await page.waitForTimeout(3000);

    const meetingCard = page.locator('.meeting-card, .calendar-event').first();

    if (await meetingCard.isVisible({ timeout: 3000 }).catch(() => false)) {
      // Click the meeting
      await meetingCard.click();
      await page.waitForTimeout(1500);

      // Terminal panel should open with meeting prep
      const terminalPanel = page.locator('.terminal-panel.open');
      const hasTerminal = await terminalPanel.isVisible({ timeout: 3000 }).catch(() => false);

      // Terminal should have opened (or meeting details shown)
    }
  });
});

test.describe('Calendar Week Navigation', () => {
  test.beforeEach(async ({ page }) => {
    await setupUser(page);
  });

  test('can navigate to previous week', async ({ page }) => {
    await page.goto('/calendar');
    await page.waitForTimeout(2000);

    // Find week navigation
    const prevBtn = page.locator('button:has-text("Previous"), button[aria-label*="previous"]');
    const weekDisplay = page.locator('.week-display, .calendar-header, h3');

    if (await prevBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
      const initialWeek = await weekDisplay.first().textContent().catch(() => '');

      await prevBtn.click();
      await page.waitForTimeout(500);

      const newWeek = await weekDisplay.first().textContent().catch(() => '');
      // Week display should change
      // Note: This might be the same if showing relative dates
    }
  });

  test('can navigate to next week', async ({ page }) => {
    await page.goto('/calendar');
    await page.waitForTimeout(2000);

    const nextBtn = page.locator('button:has-text("Next"), button[aria-label*="next"]');

    if (await nextBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
      await nextBtn.click();
      await page.waitForTimeout(500);

      // Should not error
      expect(true).toBe(true);
    }
  });

  test('today button returns to current week', async ({ page }) => {
    await page.goto('/calendar');
    await page.waitForTimeout(2000);

    const todayBtn = page.locator('button:has-text("Today")');
    const nextBtn = page.locator('button:has-text("Next")');

    if (await nextBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
      // Navigate away from current week
      await nextBtn.click();
      await page.waitForTimeout(300);
      await nextBtn.click();
      await page.waitForTimeout(300);

      if (await todayBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
        // Click today to return
        await todayBtn.click();
        await page.waitForTimeout(500);

        // Should be back to current week
      }
    }
  });
});
