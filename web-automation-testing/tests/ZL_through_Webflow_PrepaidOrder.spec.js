const { test, expect } = require('@playwright/test');

const LAUNCHPAD_URL = 'https://staging.zebralearn.com/launchpad?add-to-cart=73647&buy_now=true&_gl=1*hh16d*_gcl_au*MzQ4MDA5MjA2LjE3ODU5MTQyMTc.*_ga*MTIxNDI5MTgxNy4xNzg1OTE0MjE3*_ga_21G196HESG*czE3ODU5MTQyMTckbzEkZzEkdDE3ODU5MTQyNjgkajkkbDAkaDgxMzgzNDEwMA..*_fplc*JTJGd1N4MnpldjhrciUyRlo4eVk5ODUycHJsbkVOZG1FQmNaTHRnOVpqeVFCTEM1M040M29kbUxENTlGem9DRkdFamhzbGU5REZRczUyUkI5aGtPRGk1QmlVMGhyNEUzNG9vZURYJTJGJTJGUFd1d0JROE1MNHNPNmhGRVNHQlhrdXd0T2clM0QlM0Q.';
const COUPON_CODE = 'SURAJAUTO';
const ACTIVE_COUNTRIES_URL = 'https://store.zebralearn.com/api/v4/active-countries';
const STATES_BY_COUNTRY_URL = 'https://store.zebralearn.com/api/v4/states-by-country';
const CITIES_BY_STATE_URL = 'https://store.zebralearn.com/api/v4/cities-by-state';

test.use({ headless: false });

async function fetchJson(url) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Failed to fetch ${url}: ${response.status}`);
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
        { country: 'India', state: 'Gujarat', city: 'Surat', pincode: '395007' },
        { country: 'India', state: 'Maharashtra', city: 'Mumbai', pincode: '400001' },
        { country: 'India', state: 'Karnataka', city: 'Bengaluru', pincode: '560001' },
        { country: 'India', state: 'Delhi', city: 'New Delhi', pincode: '110001' },
        { country: 'India', state: 'Tamil Nadu', city: 'Chennai', pincode: '600001' },
        { country: 'India', state: 'Uttar Pradesh', city: 'Noida', pincode: '201301' },
        { country: 'India', state: 'Telangana', city: 'Hyderabad', pincode: '500001' },
    ];
    try {
        const countries = await fetchJson(ACTIVE_COUNTRIES_URL);
        const india = countries.find((c) => c.name === 'India') || countries[0];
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
    await page.locator('div.absolute.inset-0.z-10').first().waitFor({ state: 'hidden', timeout: 5000 }).catch(() => { });
    let wrapper;
    if (fieldType.toLowerCase().includes('country')) wrapper = page.locator('div.checkout-v2-selector').nth(0);
    else if (fieldType.toLowerCase().includes('state')) wrapper = page.locator('div.checkout-v2-selector').nth(1);
    else if (fieldType.toLowerCase().includes('city')) wrapper = page.locator('div.checkout-v2-selector').nth(2);
    else wrapper = page.locator('div.checkout-v2-selector').filter({ hasText: fieldType }).first();
    await expect(wrapper).toBeVisible({ timeout: 15000 });
    const currentText = await wrapper.innerText();
    if (currentText.includes(value)) { console.log(`'${value}' already selected.`); return; }
    const combobox = wrapper.locator('input[type="search"]');
    await wrapper.click();
    await page.waitForTimeout(500);
    await combobox.fill(value);
    await page.waitForTimeout(1000);
    const listboxId = await combobox.getAttribute('aria-controls');
    const listbox = listboxId ? page.locator(`#${listboxId}`) : page.locator('div[role="listbox"], div.checkout-v2-select-dropdown');
    const option = listbox.locator('[role="option"]').filter({ hasText: new RegExp(`^${value}$`, 'i') }).first();
    const fallbackOption = listbox.locator('[role="option"]').filter({ hasText: value }).first();
    if (await option.isVisible().catch(() => false)) { await option.click(); }
    else if (await fallbackOption.isVisible().catch(() => false)) { await fallbackOption.click(); }
    else { await combobox.press('ArrowDown'); await combobox.press('Enter'); }
    await page.waitForTimeout(500);
    console.log(`Selected '${value}' for ${fieldType}.`);
}

test('Complete checkout journey via launchpad webflow link with Prepaid Razorpay Netbanking', async ({ page }) => {
    test.setTimeout(180_000);

    const uniqueId = `${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
    const email = `zebra-playwright-${uniqueId}@example.test`;
    const password = 'Zebra@12345';
    const mobileNumber = generateUniqueIndianMobile();
    console.log(`Mobile: ${mobileNumber}`);

    // Step 1: Navigate
    await page.goto(LAUNCHPAD_URL, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.location.href.includes('checkout-v2'), { timeout: 45000 }).catch(() => { });
    await page.waitForTimeout(3000);

    // Step 2: Coupon
    const couponInput = page.getByPlaceholder(/coupon/i).first();
    if (await couponInput.isVisible().catch(() => false)) {
        await couponInput.fill(COUPON_CODE);
        const applyBtn = page.locator('button:visible').filter({ hasText: /apply/i }).first();
        if (await applyBtn.isVisible().catch(() => false)) { await applyBtn.click(); await page.waitForTimeout(2000); }
    } else {
        const couponToggle = page.locator('text=/have a coupon/i, text=/apply coupon/i').first();
        if (await couponToggle.isVisible().catch(() => false)) {
            await couponToggle.click(); await page.waitForTimeout(1000);
            if (await couponInput.isVisible().catch(() => false)) {
                await couponInput.fill(COUPON_CODE);
                const applyBtn = page.locator('button:visible').filter({ hasText: /apply/i }).first();
                if (await applyBtn.isVisible().catch(() => false)) { await applyBtn.click(); await page.waitForTimeout(2000); }
            }
        }
    }

    // Step 3: Fill form
    await page.getByPlaceholder('Full Name').first().fill('Homeland testing');
    await page.getByPlaceholder('Phone Number').first().fill(mobileNumber);
    await page.getByPlaceholder('Email Address').first().fill(email);
    const passwordInput = page.getByPlaceholder('Create Account Password').first();
    if (await passwordInput.isVisible().catch(() => false)) await passwordInput.fill(password);

    const location = await getRandomIndiaLocation();
    console.log('Location:', location);
    await page.getByPlaceholder('Type your complete address').first().fill(
        `Homeland testing, ${location.city}, ${location.state}, ${location.country}`
    );
    await page.getByPlaceholder('Enter Pincode').fill(location.pincode);
    await chooseComboboxOption(page, 'Select Country', location.country); await page.waitForTimeout(1000);
    await chooseComboboxOption(page, 'Select State', location.state); await page.waitForTimeout(1000);
    await chooseComboboxOption(page, 'Select City', location.city); await page.waitForTimeout(1000);

    // Step 4: Select Prepaid
    const prepaidRadio = page.locator('input[value="online"], input[value="prepaid"], input[value="razorpay"]').first();
    if (await prepaidRadio.isVisible().catch(() => false)) { await prepaidRadio.check({ force: true }); }
    else {
        const prepaidLabel = page.locator('text=/Pre-Paid|Prepaid/i').first();
        if (await prepaidLabel.isVisible().catch(() => false)) await prepaidLabel.click();
    }
    await page.waitForTimeout(1000);

    // Step 5: Proceed to Pay
    const visiblePay = page.locator('button:visible').filter({ hasText: /Proceed to Pay|Place Order|Pay Now/i }).first();
    await expect(visiblePay).toBeVisible();
    await visiblePay.click();

    // Step 6: Razorpay iframe
    const razorpayIframeLocator = page.locator('iframe.razorpay-checkout-frame, iframe[src*="razorpay"]').first();
    await razorpayIframeLocator.waitFor({ state: 'attached', timeout: 30000 });
    const razorpayFrame = page.frameLocator('iframe.razorpay-checkout-frame, iframe[src*="razorpay"]').first();
    const getRazorpayChildFrames = () =>
        page.frames().filter((f) => f !== page.mainFrame() && (f.url().includes('razorpay') || f.url().includes('about:blank')));

    // Step 7: Contact Details
    let contactHandled = false;
    for (let i = 0; i < 15; i++) {
        const rPhoneInput = razorpayFrame.locator('input[type="tel"]')
            .or(razorpayFrame.getByPlaceholder(/Mobile number|Mobile/i))
            .or(razorpayFrame.locator('input[placeholder*="Mobile" i]'))
            .or(razorpayFrame.locator('input[name*="contact" i]')).first();
        if (await rPhoneInput.isVisible().catch(() => false)) {
            await rPhoneInput.clear().catch(() => { }); await rPhoneInput.fill(mobileNumber); await page.waitForTimeout(500);
            const rContinueBtn = razorpayFrame.locator('button:visible').filter({ hasText: /Continue|Proceed/i }).first();
            if (await rContinueBtn.isVisible().catch(() => false)) {
                await rContinueBtn.click({ force: true }); contactHandled = true; await page.waitForTimeout(3000); break;
            }
        }
        for (const childFrame of getRazorpayChildFrames()) {
            const childPhoneInput = childFrame.locator('input[type="tel"]')
                .or(childFrame.getByPlaceholder(/Mobile number|Mobile/i))
                .or(childFrame.locator('input[placeholder*="Mobile" i]')).first();
            if (await childPhoneInput.isVisible().catch(() => false)) {
                await childPhoneInput.clear().catch(() => { }); await childPhoneInput.fill(mobileNumber); await page.waitForTimeout(500);
                const childContinueBtn = childFrame.locator('button:visible').filter({ hasText: /Continue|Proceed/i }).first();
                if (await childContinueBtn.isVisible().catch(() => false)) {
                    await childContinueBtn.click({ force: true }); contactHandled = true; await page.waitForTimeout(3000); break;
                }
            }
        }
        if (contactHandled) break;
        const directNB = razorpayFrame.locator('li, div, a, span').filter({ hasText: /^Netbanking$/i }).first()
            .or(razorpayFrame.locator('[data-method="netbanking"]').first());
        if (await directNB.isVisible().catch(() => false)) { console.log('Netbanking visible — skip contact step'); break; }
        await page.waitForTimeout(1000);
    }

    // Step 8: Netbanking tab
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
    await page.waitForTimeout(3000);

    // Step 9: Select bank
    let popupPage = null;
    const pageListener = (newPage) => { popupPage = newPage; console.log('Popup:', newPage.url()); };
    page.context().on('page', pageListener);

    const BANK_NAME = 'Bank of Baroda';
    const BANK_CODE = 'BARB_R';

    async function selectBankInFrame(frameCtx) {
        // Strategy 0: first visible suggested bank tile
        for (const sel of [
            frameCtx.locator('[data-bank]').first(),
            frameCtx.locator('[class*="bank-item"], [class*="bank_item"], [class*="BankItem"]').first(),
            frameCtx.locator('ul[class*="bank"] li, ul[class*="Bank"] li').first(),
            frameCtx.locator('li:has(img)').first(),
        ]) {
            if (await sel.isVisible().catch(() => false)) {
                const lbl = await sel.innerText().catch(() => '');
                console.log(`Strategy 0: clicking "${lbl.trim() || '(no text)'}"`);
                await sel.click({ force: true }); await page.waitForTimeout(500); return true;
            }
        }
        // Strategy 1: specific bank name tile
        for (const sel of [
            frameCtx.locator(`[data-bank="${BANK_CODE}"]`).first(),
            frameCtx.locator(`[value="${BANK_CODE}"]`).first(),
            frameCtx.locator(`img[alt*="${BANK_NAME}" i]`).first(),
            frameCtx.locator(`[aria-label*="${BANK_NAME}" i]`).first(),
            frameCtx.locator(`[title*="${BANK_NAME}" i]`).first(),
            frameCtx.locator('label, li, .bank-item, [class*="bank"]').filter({ hasText: new RegExp(`^${BANK_NAME}$`, 'i') }).first(),
        ]) {
            if (await sel.isVisible().catch(() => false)) { await sel.click({ force: true }); return true; }
        }
        // Strategy 2: <select>
        const selectEl = frameCtx.locator('select').first();
        if (await selectEl.isVisible().catch(() => false)) {
            await selectEl.selectOption({ value: BANK_CODE }).catch(async () =>
                selectEl.selectOption({ label: new RegExp(BANK_NAME, 'i') }).catch(() => { }));
            const v = await selectEl.inputValue().catch(() => '');
            if (v) return true;
        }
        // Strategy 3: search input
        const searchInput = frameCtx.locator('input[placeholder*="bank" i], input[placeholder*="search" i], input[placeholder*="other" i]').first();
        if (await searchInput.isVisible().catch(() => false)) {
            await searchInput.click({ force: true }); await page.waitForTimeout(300);
            await searchInput.clear().catch(() => { }); await searchInput.fill(BANK_NAME); await page.waitForTimeout(3000);
            for (const sugg of [
                frameCtx.locator('[role="option"]').filter({ hasText: new RegExp(BANK_NAME, 'i') }).first(),
                frameCtx.locator('[role="listbox"] li').filter({ hasText: new RegExp(BANK_NAME, 'i') }).first(),
                frameCtx.locator('[role="listbox"] [role="option"]').first(),
                frameCtx.locator('li').filter({ hasText: new RegExp(BANK_NAME, 'i') }).first(),
            ]) {
                if (await sugg.isVisible().catch(() => false)) { await sugg.click({ force: true }); await page.waitForTimeout(500); return true; }
            }
            await searchInput.press('ArrowDown'); await page.waitForTimeout(600); await searchInput.press('Enter'); return true;
        }
        // Strategy 4: any element with bank name
        const anyEl = frameCtx.locator('div, button, a, li, span').filter({ hasText: new RegExp(`\\b${BANK_NAME}\\b`, 'i') }).nth(0);
        if (await anyEl.isVisible().catch(() => false)) {
            const tag = await anyEl.evaluate((el) => el.tagName.toLowerCase()).catch(() => '');
            if (!['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'section', 'main'].includes(tag)) { await anyEl.click({ force: true }); return true; }
        }
        return false;
    }

    let bankClicked = false;
    for (let i = 0; i < 30; i++) {
        if (await selectBankInFrame(razorpayFrame)) { bankClicked = true; break; }
        for (const cf of getRazorpayChildFrames()) { if (await selectBankInFrame(cf)) { bankClicked = true; break; } }
        if (bankClicked) break;
        console.log(`Bank not found yet, attempt ${i + 1}/30`); await page.waitForTimeout(1000);
    }
    expect(bankClicked).toBe(true);

    // Step 10: Pay Now
    await page.waitForTimeout(2000);
    let payNowClicked = false;
    for (let i = 0; i < 20; i++) {
        const payBtn = razorpayFrame.locator('button').filter({ hasText: /Pay(\s+Now|\s+₹|\s+\d)?/i }).first();
        if (await payBtn.isVisible().catch(() => false)) { await payBtn.click({ force: true }); payNowClicked = true; break; }
        for (const cf of getRazorpayChildFrames()) {
            const childPayBtn = cf.locator('button').filter({ hasText: /Pay(\s+Now|\s+₹|\s+\d)?/i }).first();
            if (await childPayBtn.isVisible().catch(() => false)) { await childPayBtn.click({ force: true }); payNowClicked = true; break; }
        }
        if (payNowClicked) break;
        await page.waitForTimeout(1000);
    }
    if (!payNowClicked) console.warn('Pay Now not found — mocksharp may open anyway.');

    // Step 11: Click "Success" on Razorpay mocksharp popup window
    // The popup opens at api.razorpay.com/v1/gateway/mocksharp/payment?...
    let successClicked = false;

    async function clickSuccessOnMocksharp(p) {
        try {
            await p.waitForURL(/mocksharp|razorpay\.com\/v1\/gateway/, { timeout: 15000 });
        } catch (_) {}
        try { await p.waitForLoadState('domcontentloaded', { timeout: 10000 }); } catch (_) { }
        const url = p.url();
        console.log(`Checking popup/page URL: ${url}`);
        // Primary: green "Success" button
        const successBtn = p.locator('button').filter({ hasText: /^Success$/i }).first();
        if (await successBtn.isVisible({ timeout: 8000 }).catch(() => false)) {
            console.log(`✅ Clicking green "Success" on: ${url}`);
            await successBtn.click({ force: true });
            return true;
        }
        // Fallback: any element with "success" text
        const fallbackBtn = p.locator('button, a, input[type="submit"]').filter({ hasText: /success/i }).first();
        if (await fallbackBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
            console.log(`✅ Fallback success click on: ${url}`);
            await fallbackBtn.click({ force: true });
            return true;
        }
        return false;
    }

    // Check already-open pages first
    for (const p of page.context().pages()) {
        if (p === page) continue;
        if (await clickSuccessOnMocksharp(p)) { successClicked = true; break; }
    }

    // Wait for the popup to appear (up to 60s)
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
    if (!successClicked) console.warn('Could not click Success — proceeding anyway.');

    page.context().off('page', pageListener);

    // Step 12: Order confirmation
    await page.waitForFunction(
        () => window.location.href.includes('order') || window.location.href.includes('successful'),
        { timeout: 60000 }
    ).catch(() => { });
    const confirmedText = page.getByText(/Your order is confirmed|Order Confirmed|Thank you for your order/i);
    await expect(confirmedText).toBeVisible({ timeout: 60_000 });
    console.log('Order confirmation verified successfully on staging.zebralearn.com!');
});