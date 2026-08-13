const { test, expect } = require('@playwright/test');

// ─────────────────────────────────────────────────────────────────────────────
// Constants
// ─────────────────────────────────────────────────────────────────────────────
const HOME_URL = 'https://staging.zebralearn.com/';
const COO_PLAYBOOK_HREF_PART = 'the-coo-playbook';
const COUPON_CODE = 'rohit';
const ACTIVE_COUNTRIES_URL = 'https://store.zebralearn.com/api/v4/active-countries';
const STATES_BY_COUNTRY_URL = 'https://store.zebralearn.com/api/v4/states-by-country';
const CITIES_BY_STATE_URL = 'https://store.zebralearn.com/api/v4/cities-by-state';

test.use({ headless: false });

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────
async function fetchJson(url) {
    const response = await fetch(url);
    if (!response.ok) {
        throw new Error(`Failed to fetch ${url}: ${response.status}`);
    }
    return response.json();
}

function pickRandomItem(items) {
    return items[Math.floor(Math.random() * items.length)];
}

function generateUniqueIndianMobile() {
    const firstDigit = pickRandomItem(['9', '8', '7', '6']);
    const remainingDigits = String(Math.floor(100000000 + Math.random() * 900000000));
    return `${firstDigit}${remainingDigits.substring(0, 9)}`;
}

async function getRandomIndiaLocation() {
    const defaultLocations = [
        { country: 'India', state: 'Gujarat',       city: 'Surat',     pincode: '395007' },
        { country: 'India', state: 'Maharashtra',   city: 'Mumbai',    pincode: '400001' },
        { country: 'India', state: 'Karnataka',     city: 'Bengaluru', pincode: '560001' },
        { country: 'India', state: 'Delhi',         city: 'New Delhi', pincode: '110001' },
        { country: 'India', state: 'Tamil Nadu',    city: 'Chennai',   pincode: '600001' },
        { country: 'India', state: 'Uttar Pradesh', city: 'Noida',     pincode: '201301' },
        { country: 'India', state: 'Telangana',     city: 'Hyderabad', pincode: '500001' },
    ];
    try {
        const countries = await fetchJson(ACTIVE_COUNTRIES_URL);
        const india = countries.find((country) => country.name === 'India') || countries[0];
        const statesResponse = await fetchJson(`${STATES_BY_COUNTRY_URL}/${india.id}`);
        const states = (statesResponse.data || []).filter((s) => s.name);
        if (!states.length) return pickRandomItem(defaultLocations);
        for (let attempt = 0; attempt < 10; attempt++) {
            const state = pickRandomItem(states);
            try {
                const citiesResponse = await fetchJson(`${CITIES_BY_STATE_URL}/${state.id}`);
                const cities = citiesResponse.data || [];
                if (cities.length > 0) {
                    const city = pickRandomItem(cities);
                    const pincode = String(100000 + Math.floor(Math.random() * 900000));
                    return { country: india.name, state: state.name, city: city.name, pincode };
                }
            } catch (e) { }
        }
    } catch (e) { }
    return pickRandomItem(defaultLocations);
}

async function chooseComboboxOption(page, fieldType, value) {
    console.log(`Selecting '${value}' for '${fieldType}'...`);

    // Wait for any temporary loading overlays to disappear
    await page.locator('div.absolute.inset-0.z-10').first().waitFor({ state: 'hidden', timeout: 5000 }).catch(() => { });

    let wrapper;
    if (fieldType.toLowerCase().includes('country')) {
        wrapper = page.locator('div.checkout-v2-selector').nth(0);
    } else if (fieldType.toLowerCase().includes('state')) {
        wrapper = page.locator('div.checkout-v2-selector').nth(1);
    } else if (fieldType.toLowerCase().includes('city')) {
        wrapper = page.locator('div.checkout-v2-selector').nth(2);
    } else {
        wrapper = page.locator('div.checkout-v2-selector').filter({ hasText: fieldType }).first();
    }

    await expect(wrapper).toBeVisible({ timeout: 15000 });

    const currentText = await wrapper.innerText();
    if (currentText.includes(value)) {
        console.log(`'${value}' is already selected for ${fieldType}.`);
        return;
    }

    const combobox = wrapper.locator('input[type="search"]');

    await wrapper.click();
    await page.waitForTimeout(500);

    await combobox.fill(value);
    await page.waitForTimeout(1000);

    const listboxId = await combobox.getAttribute('aria-controls');
    const listbox = listboxId
        ? page.locator(`#${listboxId}`)
        : page.locator('div[role="listbox"], div.checkout-v2-select-dropdown');

    const option         = listbox.locator('[role="option"]').filter({ hasText: new RegExp(`^${value}$`, 'i') }).first();
    const fallbackOption = listbox.locator('[role="option"]').filter({ hasText: value }).first();

    if (await option.isVisible().catch(() => false)) {
        await option.click();
    } else if (await fallbackOption.isVisible().catch(() => false)) {
        await fallbackOption.click();
    } else {
        await combobox.press('ArrowDown');
        await combobox.press('Enter');
    }

    await page.waitForTimeout(500);
    console.log(`Successfully selected '${value}' for ${fieldType}. Selector text: "${(await wrapper.innerText()).trim()}"`);
}

async function normalizeCartQuantity(page, targetQuantity = 1) {
    const bodyText = await page.locator('body').innerText();
    const quantityMatch = bodyText.match(/Qty\s*:\s*(\d+)/);
    if (!quantityMatch) return;

    let currentQuantity = Number(quantityMatch[1]);
    while (currentQuantity > targetQuantity) {
        await page.getByRole('button', { name: '-' }).click();
        await page.waitForTimeout(500);
        const updatedText = await page.locator('body').innerText();
        const updatedMatch = updatedText.match(/Qty\s*:\s*(\d+)/);
        currentQuantity = updatedMatch ? Number(updatedMatch[1]) : currentQuantity - 1;
    }
}

// ─────────────────────────────────────────────────────────────────────────────
// Test Case
// ─────────────────────────────────────────────────────────────────────────────
test('Add Hardcopy+Digital book, Digital book, and Bundle to Cart, apply coupon, and pay via Prepaid Netbanking', async ({ page }) => {
    test.setTimeout(180_000);

    const uniqueId     = `${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
    const email        = `zebra-playwright-${uniqueId}@example.test`;
    const password     = 'Zebra@12345';
    const mobileNumber = generateUniqueIndianMobile();
    console.log(`Mobile: ${mobileNumber}`);

    // ── Step 1: Navigate to homepage ──────────────────────────────────────────
    console.log('Navigating to homepage...');
    await page.goto(HOME_URL, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(2500);

    // ── Step 2: Open Book Landing Page ────────────────────────────────────────
    console.log('Searching for COO Playbook...');
    await page.locator('input').first().fill('COO');
    await page.waitForTimeout(2000);

    const cooResult = page.locator(`a[href*="${COO_PLAYBOOK_HREF_PART}"]`).first();
    await expect(cooResult).toBeVisible();
    await cooResult.click();
    await page.waitForTimeout(2000);

    const bookUrl = page.url();
    console.log(`Captured book landing page URL: ${bookUrl}`);

    // ── Step 3: Add Hardcopy + Digital Copy ──────────────────────────────────
    console.log('Adding Hardcopy+Digital to Cart...');
    await page.getByRole('button', { name: /Hardcopy \+ Digital/i }).click();
    await page.waitForURL(/\/cart\//);
    await page.waitForTimeout(2000);

    // Ensure item quantity is normalized
    await normalizeCartQuantity(page, 1);

    // ── Step 4: Add Digital Copy of same book ───────────────────────────────
    console.log('Returning to book page to add Digital Copy...');
    await page.goto(bookUrl);
    await page.waitForTimeout(2000);

    console.log('Adding Digital Copy to Cart...');
    await page.getByRole('button', { name: /Digital Copy/i }).click();
    await page.waitForURL(/\/cart\//);
    await page.waitForTimeout(2000);

    // ── Step 5: Navigate to Bundle Category and Add Bundle ────────────────────
    console.log('Navigating to Bundles Category...');
    await page.goto(`${HOME_URL}bundles/`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(2000);

    // Scroll to see listings
    await page.evaluate(() => window.scrollBy(0, 500));
    await page.waitForTimeout(1000);

    // Click first bundle link (e.g. Bundle Combo Course or any details link containing '/bundles/')
    const firstBundleLink = page.locator('a[href*="/bundles/"]').first();
    await expect(firstBundleLink).toBeVisible();
    await firstBundleLink.click();
    await page.waitForTimeout(3000);

    console.log('Adding Hardcopy Bundle to Cart...');
    const hardcopyBundleBtn = page.getByRole('button', { name: /Hardcopy Bundle/i })
        .or(page.locator('button').filter({ hasText: /Hardcopy Bundle/i }));
    await expect(hardcopyBundleBtn).toBeVisible({ timeout: 15000 });
    await hardcopyBundleBtn.click();
    await page.waitForURL(/\/cart\//);
    await page.waitForTimeout(2000);

    // ── Step 6: Verify Cart Items ─────────────────────────────────────────────
    console.log('Verifying 3 products in Cart...');
    await page.goto(`${HOME_URL}cart/`);
    await page.waitForTimeout(2000);

    const bodyText = await page.locator('body').innerText();

    // Check if three items are visible in body text
    console.log('Cart Page content checks:');
    expect(bodyText).toContain('The COO Playbook');
    expect(bodyText).toContain('Bundle'); // Bundle text check
    
    // ── Step 7: Apply Coupon 'rohit' ──────────────────────────────────────────
    console.log(`Applying coupon: ${COUPON_CODE}`);
    await page.getByPlaceholder('Enter your coupon code').first().fill(COUPON_CODE);
    await page.locator('button:visible').filter({ hasText: 'APPLY' }).first().click();
    await page.waitForTimeout(2500);

    await expect(page.locator('body')).toContainText(new RegExp(`Coupon Applied \\(${COUPON_CODE}\\)`, 'i'));

    // ── Step 8: Proceed to Checkout (3 items) ──────────────────────────────────
    console.log('Proceeding to Checkout...');
    await Promise.all([
        page.waitForURL(/checkout-v2/),
        page.locator('button:visible').filter({ hasText: /Proceed to Checkout/i }).first().click(),
    ]);
    await page.waitForTimeout(2000);

    // ── Step 9: Fill Checkout Form ────────────────────────────────────────────
    console.log('Filling form fields...');
    await page.getByPlaceholder('Full Name').first().fill('Homeland testing');
    await page.getByPlaceholder('Phone Number').first().fill(mobileNumber);
    await page.getByPlaceholder('Email Address').first().fill(email);
    await page.getByPlaceholder('Create Account Password').first().fill(password);

    const location = await getRandomIndiaLocation();
    console.log('Location generated:', location);

    await page.getByPlaceholder('Type your complete address').first().fill(
        `Homeland testing, ${location.city}, ${location.state}, ${location.country}`,
    );
    await page.getByPlaceholder('Enter Pincode').fill(location.pincode);

    console.log('Selecting location comboboxes...');
    await chooseComboboxOption(page, 'Select Country', location.country);
    await page.waitForTimeout(1000);
    await chooseComboboxOption(page, 'Select State', location.state);
    await page.waitForTimeout(1000);
    await chooseComboboxOption(page, 'Select City', location.city);
    await page.waitForTimeout(1000);

    // ── Step 10: Select Prepaid payment option ────────────────────────────────
    console.log('Selecting Pre-Paid payment option...');
    const prepaidRadio = page.locator('input[value="online"], input[value="prepaid"], input[value="razorpay"]').first();
    if (await prepaidRadio.isVisible().catch(() => false)) {
        await prepaidRadio.check({ force: true });
    } else {
        const prepaidLabel = page.locator('text=/Pre-Paid|Prepaid/i').first();
        if (await prepaidLabel.isVisible().catch(() => false)) await prepaidLabel.click();
    }
    await page.waitForTimeout(1000);

    // ── Step 11: Click Proceed to Pay ─────────────────────────────────────────
    console.log('Proceeding to Pay...');
    const visiblePay = page.locator('button:visible').filter({ hasText: /Proceed to Pay|Place Order|Pay Now/i }).first();
    await expect(visiblePay).toBeVisible();
    await visiblePay.click();

    // ── Step 12: Wait for Razorpay iframe ─────────────────────────────────────
    console.log('Waiting for Razorpay iframe...');
    const razorpayIframeLocator = page.locator('iframe.razorpay-checkout-frame, iframe[src*="razorpay"]').first();
    await razorpayIframeLocator.waitFor({ state: 'attached', timeout: 30000 });
    const razorpayFrame = page.frameLocator('iframe.razorpay-checkout-frame, iframe[src*="razorpay"]').first();
    const getRazorpayChildFrames = () =>
        page.frames().filter((f) => f !== page.mainFrame() && (f.url().includes('razorpay') || f.url().includes('about:blank')));

    // ── Step 13: Handle Contact Details screen ────────────────────────────────
    console.log('Handling Razorpay Contact Details screen...');
    let contactHandled = false;
    for (let i = 0; i < 15; i++) {
        const rPhoneInput = razorpayFrame.locator('input[type="tel"]')
            .or(razorpayFrame.getByPlaceholder(/Mobile number|Mobile/i))
            .or(razorpayFrame.locator('input[placeholder*="Mobile" i]'))
            .or(razorpayFrame.locator('input[name*="contact" i]')).first();
        if (await rPhoneInput.isVisible().catch(() => false)) {
            await rPhoneInput.clear().catch(() => { });
            await rPhoneInput.fill(mobileNumber);
            await page.waitForTimeout(500);
            const rContinueBtn = razorpayFrame.locator('button:visible').filter({ hasText: /Continue|Proceed/i }).first();
            if (await rContinueBtn.isVisible().catch(() => false)) {
                await rContinueBtn.click({ force: true });
                contactHandled = true;
                await page.waitForTimeout(3000);
                break;
            }
        }
        for (const childFrame of getRazorpayChildFrames()) {
            const childPhoneInput = childFrame.locator('input[type="tel"]')
                .or(childFrame.getByPlaceholder(/Mobile number|Mobile/i))
                .or(childFrame.locator('input[placeholder*="Mobile" i]')).first();
            if (await childPhoneInput.isVisible().catch(() => false)) {
                await childPhoneInput.clear().catch(() => { });
                await childPhoneInput.fill(mobileNumber);
                await page.waitForTimeout(500);
                const childContinueBtn = childFrame.locator('button:visible').filter({ hasText: /Continue|Proceed/i }).first();
                if (await childContinueBtn.isVisible().catch(() => false)) {
                    await childContinueBtn.click({ force: true });
                    contactHandled = true;
                    await page.waitForTimeout(3000);
                    break;
                }
            }
        }
        if (contactHandled) break;
        const directNB = razorpayFrame.locator('li, div, a, span').filter({ hasText: /^Netbanking$/i }).first()
            .or(razorpayFrame.locator('[data-method="netbanking"]').first());
        if (await directNB.isVisible().catch(() => false)) {
            console.log('Netbanking tab visible directly — skipping contact step!');
            break;
        }
        await page.waitForTimeout(1000);
    }

    // ── Step 14: Click Netbanking tab ────────────────────────────────────────
    console.log('Selecting Netbanking option in Razorpay...');
    let netbankingClicked = false;
    async function clickNetbankingInFrame(frameCtx) {
        const byAttr = frameCtx.locator('[data-method="netbanking"], [href*="netbanking"]').first();
        if (await byAttr.isVisible().catch(() => false)) { await byAttr.click({ force: true }); return true; }
        const byText = frameCtx.locator('li, a, div, span, button').filter({ hasText: /^Net\s*banking$/i }).first();
        if (await byText.isVisible().catch(() => false)) { await byText.click({ force: true }); return true; }
        const byBroader = frameCtx.locator('li, a, div, span, button').filter({ hasText: /Net\s*banking/i }).first();
        if (await byBroader.isVisible().catch(() => false)) { await byBroader.click({ force: true }); return true; }
        return false;
    }
    for (let i = 0; i < 30; i++) {
        if (await clickNetbankingInFrame(razorpayFrame)) { netbankingClicked = true; break; }
        for (const childFrame of getRazorpayChildFrames()) {
            if (await clickNetbankingInFrame(childFrame)) { netbankingClicked = true; break; }
        }
        if (netbankingClicked) break;
        await page.waitForTimeout(1000);
    }
    expect(netbankingClicked).toBe(true);

    // Wait for bank list to render
    console.log('Waiting for bank list to load...');
    await page.waitForTimeout(3000);

    // ── Step 15: Select Bank (Bank of Baroda) ──────────────────────────────────
    let popupPage = null;
    const pageListener = (newPage) => {
        popupPage = newPage;
        console.log('New page/popup created:', newPage.url());
    };
    page.context().on('page', pageListener);

    const BANK_NAME = 'Bank of Baroda';
    const BANK_CODE = 'BARB_R';

    async function selectBankInFrame(frameCtx) {
        for (const sel of [
            frameCtx.locator('[data-bank]').first(),
            frameCtx.locator('[class*="bank-item"], [class*="bank_item"], [class*="BankItem"]').first(),
            frameCtx.locator('ul[class*="bank"] li, ul[class*="Bank"] li').first(),
            frameCtx.locator('li:has(img)').first(),
        ]) {
            if (await sel.isVisible().catch(() => false)) {
                const lbl = await sel.innerText().catch(() => '');
                console.log(`Strategy 0: clicking bank tile "${lbl.trim() || '(no text)'}"`);
                await sel.click({ force: true });
                await page.waitForTimeout(500);
                return true;
            }
        }
        for (const sel of [
            frameCtx.locator(`[data-bank="${BANK_CODE}"]`).first(),
            frameCtx.locator(`[value="${BANK_CODE}"]`).first(),
            frameCtx.locator(`img[alt*="${BANK_NAME}" i]`).first(),
            frameCtx.locator(`[aria-label*="${BANK_NAME}" i]`).first(),
            frameCtx.locator(`[title*="${BANK_NAME}" i]`).first(),
            frameCtx.locator('label, li, .bank-item, [class*="bank"]').filter({ hasText: new RegExp(`^${BANK_NAME}$`, 'i') }).first(),
        ]) {
            if (await sel.isVisible().catch(() => false)) {
                console.log(`Strategy 1: clicking tile for '${BANK_NAME}'`);
                await sel.click({ force: true });
                return true;
            }
        }
        return false;
    }

    let bankClicked = false;
    for (let i = 0; i < 30; i++) {
        if (await selectBankInFrame(razorpayFrame)) { bankClicked = true; break; }
        for (const cf of getRazorpayChildFrames()) {
            if (await selectBankInFrame(cf)) { bankClicked = true; break; }
        }
        if (bankClicked) break;
        await page.waitForTimeout(1000);
    }
    expect(bankClicked).toBe(true);

    // ── Step 16: Click Pay Now ────────────────────────────────────────────────
    console.log('Clicking Pay Now button in Razorpay...');
    await page.waitForTimeout(2000);
    let payNowClicked = false;
    for (let i = 0; i < 20; i++) {
        const payBtn = razorpayFrame.locator('button').filter({ hasText: /Pay(\s+Now|\s+₹|\s+\d)?/i }).first();
        if (await payBtn.isVisible().catch(() => false)) {
            await payBtn.click({ force: true });
            payNowClicked = true;
            break;
        }
        for (const cf of getRazorpayChildFrames()) {
            const childPayBtn = cf.locator('button').filter({ hasText: /Pay(\s+Now|\s+₹|\s+\d)?/i }).first();
            if (await childPayBtn.isVisible().catch(() => false)) {
                await childPayBtn.click({ force: true });
                payNowClicked = true;
                break;
            }
        }
        if (payNowClicked) break;
        await page.waitForTimeout(1000);
    }

    // ── Step 17: Click Success on Razorpay Mocksharp page ────────────────────
    console.log('Waiting for Razorpay mocksharp page (Success/Failure)...');
    let successClicked = false;

    async function clickSuccessOnMocksharp(p) {
        try {
            await p.waitForURL(/mocksharp|razorpay\.com\/v1\/gateway/, { timeout: 15000 });
        } catch (_) {}
        try { await p.waitForLoadState('domcontentloaded', { timeout: 10000 }); } catch (_) {}
        const url = p.url();
        console.log(`Checking popup/page URL: ${url}`);
        const successBtn = p.locator('button').filter({ hasText: /^Success$/i }).first();
        if (await successBtn.isVisible({ timeout: 8000 }).catch(() => false)) {
            console.log(`✅ Clicking green "Success" on: ${url}`);
            await successBtn.click({ force: true });
            return true;
        }
        const fallbackBtn = p.locator('button, a, input[type="submit"]').filter({ hasText: /success/i }).first();
        if (await fallbackBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
            console.log(`✅ Fallback success click on: ${url}`);
            await fallbackBtn.click({ force: true });
            return true;
        }
        return false;
    }

    for (const p of page.context().pages()) {
        if (p === page) continue;
        if (await clickSuccessOnMocksharp(p)) { successClicked = true; break; }
    }

    if (!successClicked) {
        console.log('Waiting for Razorpay mocksharp popup window...');
        try {
            const mocksharpPopup = await page.context().waitForEvent('page', { timeout: 60000 });
            console.log(`Popup opened: ${mocksharpPopup.url()}`);
            if (await clickSuccessOnMocksharp(mocksharpPopup)) successClicked = true;
        } catch (_) {
            console.warn('No popup within 60s — checking all pages as last resort...');
            for (const p of page.context().pages()) {
                if (p === page) continue;
                if (await clickSuccessOnMocksharp(p)) { successClicked = true; break; }
            }
        }
    }

    page.context().off('page', pageListener);

    // ── Step 18: Verify Order Confirmation ───────────────────────────────────
    console.log('Waiting for order confirmation...');
    await page.waitForFunction(
        () => window.location.href.includes('order') || window.location.href.includes('successful'),
        { timeout: 60000 }
    ).catch(() => { });

    const confirmedText = page.getByText(/Your order is confirmed|Order Confirmed|Thank you for your order/i);
    await expect(confirmedText).toBeVisible({ timeout: 60_000 });
    console.log('Order confirmation verified successfully!');
});
