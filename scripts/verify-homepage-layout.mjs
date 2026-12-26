import assert from 'node:assert/strict';

export async function verifyHomepage(browser, localOrigin) {
  // The consent UI requires the public hostname. Serve every request from the
  // local build and block third parties, including analytics after opt-in.
  for (const width of [320, 375, 390, 430, 768, 1440]) {
    const context = await browser.newContext({
      viewport: { width, height: 844 },
      reducedMotion: 'reduce',
      locale: 'en-US',
      serviceWorkers: 'block',
    });
    try {
      // Render once per viewport. Reuse this anonymous HTML on consent reloads
      // so optional catalog network retries do not dominate browser timing.
      const documentResponse = await context.request.get(localOrigin + '/');
      assert.equal(documentResponse.status(), 200);
      const html = await documentResponse.text();
      await context.route('**/*', async route => {
        const url = new URL(route.request().url());
        if (url.origin !== 'https://rythm-os.com') return route.abort();
        if (route.request().isNavigationRequest() && url.pathname === '/') {
          return route.fulfill({ contentType: 'text/html', body: html });
        }
        if (url.pathname === '/api/analytics/public-events') return route.fulfill({ status: 204 });
        const response = await route.fetch({
          url: localOrigin + url.pathname + url.search,
          maxRedirects: 0,
        });
        await route.fulfill({ response });
      });
      const page = await context.newPage();
      await page.goto('https://rythm-os.com/', { waitUntil: 'domcontentloaded' });
      const consent = page.locator('aside[aria-label="Analytics consent"]');
      await consent.waitFor();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      if (width <= 430) {
        const action = await page.locator('.boardroom-primary').boundingBox();
        const art = await page.locator('.boardroom-hero-art').boundingBox();
        const banner = await consent.boundingBox();
        assert.ok(action.y + action.height <= Math.min(art.y, banner.y), 'Demo action should precede art and banner');
      }
      const choice = width === 375 ? 'Accept analytics' : 'Decline';
      await Promise.all([
        page.waitForEvent('domcontentloaded'),
        consent.getByRole('button', { name: choice, exact: true }).click(),
      ]);
      assert.ok((await context.cookies()).some(cookie =>
        cookie.name === 'rythm_analytics_consent_v2' && cookie.value === (choice === 'Decline' ? 'denied' : 'granted')
      ));
      await consent.waitFor({ state: 'hidden' });
      if (width <= 768) {
        await page.getByRole('button', { name: 'Menu', exact: true }).click();
        await page.getByRole('dialog', { name: 'Public navigation menu' })
          .getByRole('button', { name: 'Learn RYTHM', exact: true }).click();
        await page.locator('.marketing-guide-dialog').waitFor();
      }
      console.log('PASS homepage navigation, consent and layout at width', width);
    } finally {
      await context.unrouteAll({ behavior: 'ignoreErrors' });
      await context.close();
    }
  }
}
