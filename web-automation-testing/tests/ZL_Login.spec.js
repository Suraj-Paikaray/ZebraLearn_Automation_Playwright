const { test, expect } = require('@playwright/test');

// ─────────────────────────────────────────────────────────────────────────────
// ZebraLearn Staging Login Tests
// URL: https://staging.zebralearn.com/auth/login/
// ─────────────────────────────────────────────────────────────────────────────

const LOGIN_URL = 'https://staging.zebralearn.com/auth/login/';
const VALID_EMAIL = 'aceerp.suraj@gmail.com';
const VALID_PASSWORD = 'Abcd@123';

test.use({ headless: false });

// ─────────────────────────────────────────────────────────────────────────────
// Test 1: Successful login with valid credentials
// ─────────────────────────────────────────────────────────────────────────────
test('Login with valid credentials and verify session created', async ({ page }) => {
  test.setTimeout(60_000);

  console.log('Navigating to ZebraLearn staging login page...');
  await page.goto(LOGIN_URL, { waitUntil: 'domcontentloaded' });
  await expect(page).toHaveURL(LOGIN_URL);

  console.log('Filling login credentials...');
  await page.getByPlaceholder(/email/i).first().fill(VALID_EMAIL);
  await page.getByPlaceholder(/password/i).first().fill(VALID_PASSWORD);

  // Listen for the session API response before clicking login
  const sessionResponsePromise = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      (response.url().includes('/sessions/email') || response.url().includes('/sessions')),
    { timeout: 30000 }
  ).catch(() => null);

  console.log('Clicking Login / Sign in button...');
  const loginBtn = page
    .locator('button')
    .filter({ hasText: /^(Login|Log in|Sign in|Log In)$/i })
    .first();
  await expect(loginBtn).toBeVisible({ timeout: 10000 });
  await loginBtn.click();

  // Wait for session API call
  const sessionResponse = await sessionResponsePromise;
  if (sessionResponse) {
    console.log(`Session API responded with status: ${sessionResponse.status()}`);
    expect(sessionResponse.status()).toBeLessThan(400); // 200 or 201
  } else {
    console.log('Session API response not intercepted — checking redirect instead.');
  }

  // Verify redirect away from the login page (to dashboard / home)
  await page.waitForFunction(
    (loginUrl) => !window.location.href.includes(loginUrl),
    LOGIN_URL,
    { timeout: 30000 }
  ).catch(() => {});

  const currentUrl = page.url();
  console.log(`Redirected to: ${currentUrl}`);
  expect(currentUrl).not.toContain('/auth/login');

  console.log('Login successful!');
});