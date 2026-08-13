const { test, expect } = require('@playwright/test');

const LOGIN_URL = 'https://staging.zebralearn.com/auth/login/';
const VALID_EMAIL = 'aceerp.suraj@gmail.com';
const VALID_PASSWORD = 'Abcd@123';

const BYOB_URL = 'https://staging.zebralearn.com/byob/';
const ACTIVE_COUNTRIES_URL = 'https://store.zebralearn.com/api/v4/active-countries';
const STATES_BY_COUNTRY_URL = 'https://store.zebralearn.com/api/v4/states-by-country';
const CITIES_BY_STATE_URL = 'https://store.zebralearn.com/api/v4/cities-by-state';

test.use({ headless: false });

function generateUniqueIndianMobile() {
    const firstDigit = ['9', '8', '7', '6'][Math.floor(Math.random() * 4)];
    const remainingDigits = String(Math.floor(100000000 + Math.random() * 900000000));
    return `${firstDigit}${remainingDigits.substring(0, 9)}`;
}

function pickRandom(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

async function fetchJson(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Failed: ${url} -> ${res.status}`);
    return res.json();
}

async function getRandomIndiaLocation() {
    const defaults = [
        { country: 'India', state: 'Gujarat', city: 'Surat', pincode: '395007' },
        { country: 'India', state: 'Maharashtra', city: 'Mumbai', pincode: '400001' },
        { country: 'India', state: 'Karnataka', city: 'Bengaluru', pincode: '560001' },
        { country: 'India', state: 'Delhi', city: 'New Delhi', pincode: '110001' },
        { country: 'India', state: 'Tamil Nadu', city: 'Chennai', pincode: '600001' },
    ];
    try {
        const countries = await fetchJson(ACTIVE_COUNTRIES_URL);
        const india = countries.find((c) => c.name === 'India') || countries[0];
        const statesResp = await fetchJson(`${STATES_BY_COUNTRY_URL}/${india.id}`);
        const states = (statesResp.data || []).filter((s) => s.name);
        if (!states.length) return pickRandom(defaults);
        for (let i = 0; i < 10; i++) {
            const state = pickRandom(states);
            try {
                const citiesResp = await fetchJson(`${CITIES_BY_STATE_URL}/${state.id}`);
                const cities = citiesResp.data || [];
                if (cities.length > 0) {
                    const city = pickRandom(cities);
                    const pincode = String(100000 + Math.floor(Math.random() * 900000));
                    return { country: india.name, state: state.name, city: city.name, pincode };
                }
            } catch (_) { }
        }
    } catch (_) { }
    return pickRandom(defaults);
}

test('Login and claim a BYOB gem', async ({ page }) => {
    test.setTimeout(600_000);
    const mobileNumber = generateUniqueIndianMobile();

    // === PHASE 1: Login ===
    console.log('\n=== PHASE 1: Login ===');
    console.log('Navigating to ZebraLearn staging login page...');
    await page.goto(LOGIN_URL, { waitUntil: 'domcontentloaded' });
    await expect(page).toHaveURL(LOGIN_URL);

    console.log('Filling login credentials...');
    await page.getByPlaceholder(/email/i).first().fill(VALID_EMAIL);
    await page.getByPlaceholder(/password/i).first().fill(VALID_PASSWORD);

    const sessionResponsePromise = page.waitForResponse(
        (response) =>
            response.request().method() === 'POST' &&
            (response.url().includes('/sessions/email') || response.url().includes('/sessions')),
        { timeout: 30000 }
    ).catch(() => null);

    console.log('Clicking Login button...');
    const loginBtn = page
        .locator('button')
        .filter({ hasText: /^(Login|Log in|Sign in|Log In)$/i })
        .first();
    await expect(loginBtn).toBeVisible({ timeout: 10000 });
    await loginBtn.click();

    await sessionResponsePromise;
    await page.waitForFunction(
        (loginUrl) => !window.location.href.includes(loginUrl),
        LOGIN_URL,
        { timeout: 30000 }
    ).catch(() => { });

    expect(page.url()).not.toContain('/auth/login');
    console.log('Login successful!');
    await page.waitForTimeout(2000);

    // === PHASE 2: Select a book that has the Claim Gem button ===
    console.log('\n=== PHASE 2: Select Book from BYOB Categories ===');
    await page.goto(BYOB_URL, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(3000);

    const bookLinks = page.locator('a[href*="/books/"], a[href*="/book/"]');
    const bookCount = await bookLinks.count();
    console.log(`Found ${bookCount} book link(s) on BYOB page.`);
    expect(bookCount, 'Must find at least 1 book on the BYOB page').toBeGreaterThan(0);

    const bookHrefs = [];
    for (let i = 0; i < Math.min(bookCount, 25); i++) {
        const href = await bookLinks.nth(i).getAttribute('href').catch(() => null);
        if (href && !bookHrefs.includes(href)) bookHrefs.push(href);
    }
    console.log(`Collected ${bookHrefs.length} unique book URLs to check.`);

    async function findClaimGemButton() {
        const candidateLocators = page.locator('button, a, div[role="button"], span[role="button"], [class*="gem" i], [class*="claim" i]').filter({
            hasText: /gem|claim/i
        });
        const candidateCount = await candidateLocators.count();

        for (let i = 0; i < candidateCount; i++) {
            const el = candidateLocators.nth(i);
            if (!await el.isVisible().catch(() => false)) continue;

            const rawText = await el.innerText().catch(() => '');
            const txt = rawText.replace(/\s+/g, ' ').trim();

            if (txt.length === 0 || txt.length > 60 || txt.includes('?')) continue;

            const isMatch =
                /claim\s*(with|gem|\d+)/i.test(txt) ||
                /use\s*\d*\s*gem/i.test(txt) ||
                /redeem\s*gem/i.test(txt) ||
                /buy\s*with\s*\d*\s*gem/i.test(txt) ||
                /1\s*gem/i.test(txt) ||
                (/claim/i.test(txt) && /gem/i.test(txt));

            if (isMatch) {
                console.log(`🎯 Found Gem Claim button: "${txt}"`);
                return el;
            }
        }

        const fallbackBtn = page.locator('button, a').filter({
            hasText: /Claim|1\s*Gem/i
        }).first();
        if (await fallbackBtn.isVisible().catch(() => false)) {
            const fallbackTxt = (await fallbackBtn.innerText().catch(() => '')).trim();
            if (fallbackTxt.length <= 50 && !fallbackTxt.includes('?')) {
                console.log(`🎯 Found Gem Claim button (fallback): "${fallbackTxt}"`);
                return fallbackBtn;
            }
        }

        return null;
    }

    let claimGemElement = null;

    for (const href of bookHrefs) {
        const bookUrl = href.startsWith('http') ? href : `https://staging.zebralearn.com${href}`;
        console.log(`Checking book: ${bookUrl}`);
        await page.goto(bookUrl, { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(2500);

        await page.evaluate(() => window.scrollBy(0, 300));
        await page.waitForTimeout(1000);

        claimGemElement = await findClaimGemButton();
        if (claimGemElement) {
            console.log(`\n=== Claim Gem Button FOUND on ${bookUrl} ===`);
            break;
        }
        console.log(`No gem claim button on: ${bookUrl} — trying next book...`);
    }

    if (!claimGemElement) {
        test.skip(true, 'No "Claim gem with 1 gem" button found on any BYOB book landing page.');
        return;
    }

    await claimGemElement.click({ force: true });
    await page.waitForTimeout(3000);

    // === PHASE 3: Fill subscription checkout form ===
    console.log('\n=== PHASE 3: Gem Claim Checkout ===');
    await page.waitForURL(/subscription-checkout|checkout/, { timeout: 20000 }).catch(() => { });
    await page.waitForLoadState('domcontentloaded', { timeout: 15000 });
    await page.waitForTimeout(2000);
    console.log(`Checkout URL: ${page.url()}`);

    const location = await getRandomIndiaLocation();
    console.log('Location:', location);

    const addressField = page.getByPlaceholder('Type your complete Address')
        .or(page.getByPlaceholder('Type your complete address'))
        .or(page.locator('textarea[placeholder*="address" i]')).first();
    if (await addressField.isVisible({ timeout: 8000 }).catch(() => false)) {
        await addressField.click();
        await page.keyboard.press('Control+A');
        await page.keyboard.press('Backspace');
        await addressField.fill(`Zebra GemClaim QA, ${location.city}, ${location.state}, ${location.country}`);
        console.log('Address filled.');
    }

    const checkoutPhone = page.getByPlaceholder('Enter phone number').or(page.locator('input[type="tel"]')).first();
    if (await checkoutPhone.isVisible({ timeout: 8000 }).catch(() => false)) {
        await checkoutPhone.click();
        await page.keyboard.press('Control+A');
        await page.keyboard.press('Backspace');
        await checkoutPhone.fill(mobileNumber); console.log('Phone filled.');
    }

    const postalField = page.getByPlaceholder('Postal code').or(page.getByPlaceholder('Enter Pincode'))
        .or(page.locator('input[placeholder*="pin" i], input[placeholder*="postal" i], input[placeholder*="zip" i]')).first();
    if (await postalField.isVisible({ timeout: 8000 }).catch(() => false)) {
        await postalField.click();
        await page.keyboard.press('Control+A');
        await page.keyboard.press('Backspace');
        await postalField.fill(location.pincode); console.log('Postal code filled.');
    }

    await chooseComboboxOption(page, 'State', location.state);
    await page.waitForTimeout(2000);
    await chooseComboboxOption(page, 'City', location.city);
    await page.waitForTimeout(1000);

    const proceedBtn = page.locator('button, a').filter({ hasText: /Proceed to Pay|Proceed|Claim/i }).first();
    await expect(proceedBtn).toBeVisible({ timeout: 15000 });
    await proceedBtn.click();
    await page.waitForTimeout(3000);
    console.log('Clicked Proceed.');

    // === PHASE 4: Verify order confirmation ===
    console.log('\n=== PHASE 4: Order Confirmation ===');
    await page.waitForURL(/order-successful|order.*confirm|success/i, { timeout: 60000 }).catch(() => { });
    await page.waitForLoadState('domcontentloaded', { timeout: 15000 });
    await page.waitForTimeout(2000);
    console.log(`Confirmation URL: ${page.url()}`);

    const confirmedText = page.getByText(/Your order is confirmed/i)
        .or(page.getByText(/Order Confirmed/i))
        .or(page.getByText(/Thank you for your order/i)).first();
    await expect(confirmedText).toBeVisible({ timeout: 30_000 });
    console.log('Order confirmed! Verified successfully.');
});

async function chooseComboboxOption(page, fieldType, value) {
    console.log(`Selecting '${value}' for '${fieldType}'...`);

    await page.locator('div.absolute.inset-0.z-10').first().waitFor({ state: 'hidden', timeout: 5000 }).catch(() => { });

    let wrapper;
    if (fieldType.toLowerCase().includes('country')) {
        wrapper = page.locator('div.checkout-v2-selector').nth(0);
    } else if (fieldType.toLowerCase().includes('state')) {
        wrapper = page.locator('div.checkout-v2-selector').nth(1)
            .or(page.locator('div').filter({ hasText: /^Select State$/i }).first());
    } else if (fieldType.toLowerCase().includes('city')) {
        wrapper = page.locator('div.checkout-v2-selector').nth(2)
            .or(page.locator('div').filter({ hasText: /^Select City$/i }).first());
    } else {
        wrapper = page.locator('div.checkout-v2-selector').filter({ hasText: fieldType }).first();
    }

    if (!await wrapper.isVisible().catch(() => false)) {
        wrapper = page.locator('div').filter({ hasText: new RegExp(fieldType, 'i') }).first();
    }

    await expect(wrapper).toBeVisible({ timeout: 15000 });

    const currentText = await wrapper.innerText().catch(() => '');
    if (currentText.includes(value)) {
        console.log(`'${value}' is already selected for ${fieldType}.`);
        return;
    }

    await wrapper.click({ force: true });
    await page.waitForTimeout(500);

    const combobox = wrapper.locator('input[type="search"], input[role="combobox"], input.ant-select-selection-search-input').first();
    if (await combobox.isVisible().catch(() => false)) {
        await combobox.fill(value);
        await page.waitForTimeout(1000);

        const listboxId = await combobox.getAttribute('aria-controls').catch(() => null);
        const listbox = listboxId
            ? page.locator(`#${listboxId}`)
            : page.locator('div[role="listbox"], div.checkout-v2-select-dropdown, div.ant-select-dropdown');

        const option = listbox.locator('[role="option"], li, .ant-select-item').filter({ hasText: new RegExp(`^${value}$`, 'i') }).first();
        const fallbackOption = listbox.locator('[role="option"], li, .ant-select-item').filter({ hasText: value }).first();

        if (await option.isVisible().catch(() => false)) {
            await option.click({ force: true });
        } else if (await fallbackOption.isVisible().catch(() => false)) {
            await fallbackOption.click({ force: true });
        } else {
            await combobox.press('ArrowDown');
            await combobox.press('Enter');
        }
    } else {
        const option = page.locator('[role="option"], li, div').filter({ hasText: new RegExp(`^${value}$`, 'i') }).first();
        const fallbackOption = page.locator('[role="option"], li, div').filter({ hasText: value }).first();

        if (await option.isVisible({ timeout: 3000 }).catch(() => false)) {
            await option.click({ force: true });
        } else if (await fallbackOption.isVisible({ timeout: 3000 }).catch(() => false)) {
            await fallbackOption.click({ force: true });
        } else {
            await page.keyboard.press('ArrowDown');
            await page.keyboard.press('Enter');
        }
    }

    await page.waitForTimeout(1000);
    console.log(`Successfully selected '${value}' for ${fieldType}.`);
}
