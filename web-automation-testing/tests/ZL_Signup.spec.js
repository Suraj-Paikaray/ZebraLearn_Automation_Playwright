const { test, expect } = require('@playwright/test');

test.use({ headless: false });

test('Sign up a new ZebraLearn staging user', async ({ page }) => {
    await page.goto('https://staging.zebralearn.com/auth/login/');
    await page.getByRole('link', { name: 'Sign up' }).click();
    await expect(page).toHaveURL('https://staging.zebralearn.com/auth/sign_up/');

    const uniqueId = `${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
    const email = `zebra-playwright-${uniqueId}@example.test`;

    await page.getByPlaceholder('Full Name').fill('Zebra Playwright QA');
    await page.getByPlaceholder('Email').fill(email);
    await page.getByPlaceholder('81234 56789').fill('9876543210');
    await page.getByPlaceholder('Password').fill('Zebra@12345');

    const accountCreated = page.waitForResponse(
        (response) =>
            response.request().method() === 'POST' &&
            new URL(response.url()).pathname === '/v1/account',
    );
    const emailSessionCreated = page.waitForResponse(
        (response) =>
            response.request().method() === 'POST' &&
            new URL(response.url()).pathname === '/v1/account/sessions/email',
    );
    const jwtCreated = page.waitForResponse(
        (response) =>
            response.request().method() === 'POST' &&
            new URL(response.url()).pathname === '/v1/account/jwts',
    );

    await page.getByRole('button', { name: 'Sign up', exact: true }).click();

    await expect((await accountCreated).status()).toBe(201);
    await expect((await emailSessionCreated).status()).toBe(201);
    await expect((await jwtCreated).status()).toBe(201);

    console.log('Signup email:', email);
});
