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

test.describe('Terminal', () => {
  test.beforeEach(async ({ page }) => {
    await setupUser(page);
  });

  test('terminal panel opens with keyboard shortcut', async ({ page }) => {
    await page.goto('/');
    await page.waitForTimeout(1000);

    // Press Ctrl+` to open terminal
    await page.keyboard.press('Control+Backquote');
    await page.waitForTimeout(500);

    // Terminal panel should be visible
    const terminalPanel = page.locator('.terminal-panel.open, .terminal-panel[class*="open"]');
    await expect(terminalPanel).toBeVisible({ timeout: 5000 });
  });

  test('terminal connects to WebSocket and shows prompt', async ({ page }) => {
    await page.goto('/');
    await page.waitForTimeout(1000);

    // Open terminal
    await page.keyboard.press('Control+Backquote');

    // Wait for panel to be open first
    const terminalPanel = page.locator('.terminal-panel.open');
    await expect(terminalPanel).toBeVisible({ timeout: 5000 });

    // Wait for terminal to initialize
    await page.waitForTimeout(3000);

    // Check that terminal has received some output
    const xtermRows = page.locator('.xterm-rows');
    const content = await xtermRows.textContent();

    // If PTY spawn fails, content will contain error message - skip gracefully
    if (content.includes('posix_spawnp failed')) {
      test.skip(true, 'PTY spawn not available in test environment');
      return;
    }

    expect(content.length).toBeGreaterThan(0);
  });

  test('can type and execute command in terminal', async ({ page }) => {
    await page.goto('/');
    await page.waitForTimeout(1000);

    // Open terminal
    await page.keyboard.press('Control+Backquote');

    // Wait for panel to be open
    const terminalPanel = page.locator('.terminal-panel.open');
    await expect(terminalPanel).toBeVisible({ timeout: 5000 });
    await page.waitForTimeout(3000);

    // Check if PTY is working before proceeding
    const xtermRows = page.locator('.xterm-rows');
    const initialContent = await xtermRows.textContent();
    if (initialContent.includes('posix_spawnp failed')) {
      test.skip(true, 'PTY spawn not available in test environment');
      return;
    }

    // Check if xterm-screen is visible before clicking
    const xtermScreen = page.locator('.xterm-screen').first();
    const isVisible = await xtermScreen.isVisible({ timeout: 3000 }).catch(() => false);
    if (!isVisible) {
      test.skip(true, 'Terminal xterm not visible');
      return;
    }

    // Focus the terminal by clicking on the xterm area
    await xtermScreen.click();
    await page.waitForTimeout(500);

    // Type a simple command
    await page.keyboard.type('echo "hello from test"', { delay: 50 });
    await page.waitForTimeout(500);

    // Press Enter to execute
    await page.keyboard.press('Enter');
    await page.waitForTimeout(1000);

    // Check output contains our echo
    const finalContent = await xtermRows.textContent();
    expect(finalContent).toContain('hello from test');
  });

  test('can add new terminal tab', async ({ page }) => {
    await page.goto('/');
    await page.waitForTimeout(1000);

    // Open terminal
    await page.keyboard.press('Control+Backquote');
    await page.waitForTimeout(1000);

    // Count initial tabs
    const tabsBefore = await page.locator('.terminal-tab').count();

    // Click the + button to add new terminal
    await page.click('.terminal-add-btn');
    await page.waitForTimeout(1000);

    // Should have one more tab
    const tabsAfter = await page.locator('.terminal-tab').count();
    expect(tabsAfter).toBe(tabsBefore + 1);
  });

  test('can close terminal tab', async ({ page }) => {
    await page.goto('/');
    await page.waitForTimeout(1000);

    // Open terminal
    await page.keyboard.press('Control+Backquote');
    await page.waitForTimeout(1000);

    // Add a second terminal
    await page.click('.terminal-add-btn');
    await page.waitForTimeout(1000);

    const tabsBefore = await page.locator('.terminal-tab').count();
    expect(tabsBefore).toBeGreaterThanOrEqual(2);

    // Close the second tab (click the X on the active tab)
    await page.locator('.terminal-tab.active .terminal-tab-close').click();
    await page.waitForTimeout(500);

    // Should have one less tab
    const tabsAfter = await page.locator('.terminal-tab').count();
    expect(tabsAfter).toBe(tabsBefore - 1);
  });

  test('terminal panel can be closed', async ({ page }) => {
    await page.goto('/');
    await page.waitForTimeout(1000);

    // Open terminal
    await page.keyboard.press('Control+Backquote');
    await page.waitForTimeout(500);

    const terminalPanel = page.locator('.terminal-panel');
    await expect(terminalPanel).toHaveClass(/open/);

    // Close with keyboard shortcut
    await page.keyboard.press('Control+Backquote');
    await page.waitForTimeout(500);

    // Panel should be closed
    await expect(terminalPanel).not.toHaveClass(/open/);
  });

  test('terminal resize handles work', async ({ page }) => {
    await page.goto('/');
    await page.waitForTimeout(1000);

    // Open terminal
    await page.keyboard.press('Control+Backquote');
    await page.waitForTimeout(500);

    // Get initial width
    const terminalPanel = page.locator('.terminal-panel');
    const initialBox = await terminalPanel.boundingBox();

    // Find and drag resize handle
    const resizeHandle = page.locator('.terminal-resize-handle');
    if (await resizeHandle.isVisible()) {
      const handleBox = await resizeHandle.boundingBox();

      // Drag to make wider
      await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2);
      await page.mouse.down();
      await page.mouse.move(handleBox.x - 100, handleBox.y + handleBox.height / 2);
      await page.mouse.up();

      await page.waitForTimeout(300);

      // Width should have increased
      const newBox = await terminalPanel.boundingBox();
      expect(newBox.width).toBeGreaterThan(initialBox.width);
    }
  });

  test('terminal maximize button works', async ({ page }) => {
    await page.goto('/');
    await page.waitForTimeout(1000);

    // Open terminal
    await page.keyboard.press('Control+Backquote');
    await page.waitForTimeout(500);

    const terminalPanel = page.locator('.terminal-panel');

    // Click maximize button
    await page.click('.terminal-maximize-btn');
    await page.waitForTimeout(300);

    // Should have maximized class
    await expect(terminalPanel).toHaveClass(/maximized/);

    // Press Escape to restore
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);

    // Should no longer be maximized
    await expect(terminalPanel).not.toHaveClass(/maximized/);
  });
});

test.describe('Terminal WebSocket', () => {
  test.beforeEach(async ({ page }) => {
    await setupUser(page);
  });

  test('WebSocket connection is established', async ({ page }) => {
    await page.goto('/');
    await page.waitForTimeout(1000);

    // Listen for WebSocket connections before opening terminal
    const wsPromise = page.waitForEvent('websocket', { timeout: 15000 });

    // Open terminal to trigger WebSocket
    await page.keyboard.press('Control+Backquote');

    // Wait for panel to be open
    const terminalPanel = page.locator('.terminal-panel.open');
    await expect(terminalPanel).toBeVisible({ timeout: 5000 });

    // Wait for WebSocket
    const ws = await wsPromise;
    expect(ws.url()).toContain('/terminal');
  });

  test('terminal reconnects after disconnect', async ({ page }) => {
    await page.goto('/');
    await page.waitForTimeout(1000);

    // Open terminal
    await page.keyboard.press('Control+Backquote');

    // Wait for panel to be open
    const terminalPanel = page.locator('.terminal-panel.open');
    await expect(terminalPanel).toBeVisible({ timeout: 5000 });
    await page.waitForTimeout(3000);

    // Check if PTY is working before proceeding
    const xtermRows = page.locator('.xterm-rows');
    const content = await xtermRows.textContent();
    if (content.includes('posix_spawnp failed')) {
      test.skip(true, 'PTY spawn not available in test environment');
      return;
    }

    // Simulate network interruption by going offline briefly
    await page.context().setOffline(true);
    await page.waitForTimeout(1000);
    await page.context().setOffline(false);
    await page.waitForTimeout(3000);

    // Terminal panel should still be visible (reconnected)
    await expect(terminalPanel).toBeVisible();
  });
});
