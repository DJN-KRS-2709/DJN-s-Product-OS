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

  const tourOverlay = page.locator('.tour-overlay');
  if (await tourOverlay.isVisible({ timeout: 2000 }).catch(() => false)) {
    const closeBtn = page.locator('.tour-close');
    if (await closeBtn.isVisible({ timeout: 1000 }).catch(() => false)) {
      await closeBtn.click();
      await page.waitForTimeout(500);
    }
  }
}

// Validates that an href is a proper URL or valid relative path, not a broken value
function isValidHref(href) {
  if (!href) return false

  // Broken values we want to catch
  const broken = [
    '[object Object]',
    'undefined',
    'null',
    'NaN',
    '[object',
    'function ',
  ];
  for (const bad of broken) {
    if (href.includes(bad)) return false;
  }

  // Allow anchors, relative paths, protocol-relative, and absolute URLs
  if (href.startsWith('#')) return true;
  if (href.startsWith('/')) return true;
  if (href.startsWith('mailto:')) return true;
  if (href.startsWith('tel:')) return true;

  // Validate absolute URLs
  try {
    new URL(href);
    return true;
  } catch {
    // Not a valid absolute URL — could still be a relative path
    // Relative paths without leading slash (e.g. "foo/bar") are valid HTML
    // but should not contain object stringifications
    return !href.startsWith('[') && !href.startsWith('function');
  }
}

// Collect all <a> hrefs on the current page
async function collectLinks(page) {
  return page.evaluate(() => {
    const anchors = document.querySelectorAll('a[href]');
    return Array.from(anchors).map(a => ({
      href: a.getAttribute('href'),
      text: a.textContent?.trim().substring(0, 80) || '',
      outerHTML: a.outerHTML.substring(0, 200),
    }));
  });
}

test.describe('Link Validation', () => {
  test.beforeEach(async ({ page }) => {
    await setupUser(page);
  });

  const pages = [
    { name: 'Dashboard', path: '/' },
    { name: 'OKRs', path: '/okrs' },
    { name: 'Metrics', path: '/metrics' },
    { name: 'Updates', path: '/updates' },
    { name: 'Tasks', path: '/tasks' },
    { name: 'Calendar', path: '/calendar' },
    { name: 'Settings', path: '/settings' },
  ];

  for (const pg of pages) {
    test(`all links on ${pg.name} page resolve to valid URLs`, async ({ page }) => {
      await page.goto(pg.path);
      // Wait for page content to render
      await page.waitForTimeout(2000);

      const links = await collectLinks(page);

      const broken = links.filter(l => !isValidHref(l.href));

      if (broken.length > 0) {
        const details = broken
          .map(l => `  href="${l.href}" text="${l.text}"`)
          .join('\n');
        expect(broken, `Found broken links on ${pg.name}:\n${details}`).toHaveLength(0);
      }
    });
  }

  test('no link href contains [object Object]', async ({ page }) => {
    // Visit each main page and aggregate
    const allBroken = [];

    for (const pg of pages) {
      await page.goto(pg.path);
      await page.waitForTimeout(1500);

      const links = await collectLinks(page);
      for (const link of links) {
        if (link.href.includes('[object Object]') || link.href.includes('[object ')) {
          allBroken.push({ page: pg.name, ...link });
        }
      }
    }

    if (allBroken.length > 0) {
      const details = allBroken
        .map(l => `  [${l.page}] href="${l.href}" text="${l.text}"`)
        .join('\n');
      expect(allBroken, `Links with [object Object] in href:\n${details}`).toHaveLength(0);
    }
  });

  test('no link href is "undefined" or "null"', async ({ page }) => {
    const allBroken = [];

    for (const pg of pages) {
      await page.goto(pg.path);
      await page.waitForTimeout(1500);

      const links = await collectLinks(page);
      for (const link of links) {
        if (link.href === 'undefined' || link.href === 'null' ||
            link.href.includes('/undefined') || link.href.includes('/null')) {
          allBroken.push({ page: pg.name, ...link });
        }
      }
    }

    if (allBroken.length > 0) {
      const details = allBroken
        .map(l => `  [${l.page}] href="${l.href}" text="${l.text}"`)
        .join('\n');
      expect(allBroken, `Links with undefined/null in href:\n${details}`).toHaveLength(0);
    }
  });

  test('external links have valid URL format', async ({ page }) => {
    const allBroken = [];

    for (const pg of pages) {
      await page.goto(pg.path);
      await page.waitForTimeout(1500);

      const links = await collectLinks(page);
      for (const link of links) {
        // Only check links that look like they should be external URLs
        if (link.href.startsWith('http://') || link.href.startsWith('https://')) {
          try {
            new URL(link.href);
          } catch {
            allBroken.push({ page: pg.name, ...link });
          }
        }
      }
    }

    if (allBroken.length > 0) {
      const details = allBroken
        .map(l => `  [${l.page}] href="${l.href}" text="${l.text}"`)
        .join('\n');
      expect(allBroken, `External links with invalid URL format:\n${details}`).toHaveLength(0);
    }
  });
});
