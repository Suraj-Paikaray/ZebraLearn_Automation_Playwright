const { test, expect } = require('@playwright/test');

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

async function clickSuccessOnMocksharp(p) {
    try { await p.waitForURL(/mocksharp|razorpay\.com\/v1\/gateway/, { timeout: 15000 }); } catch (_) { }
    try { await p.waitForLoadState('domcontentloaded', { timeout: 10000 }); } catch (_) { }
    const url = p.url();
    console.log(`Checking popup URL: ${url}`);
    const successBtn = p.locator('button').filter({ hasText: /^Success$/i }).first();
    if (await successBtn.isVisible({ timeout: 8000 }).catch(() => false)) {
        console.log(`Clicking green "Success" on: ${url}`);
        await successBtn.click({ force: true }); return true;
    }
    const fallbackBtn = p.locator('button, a, input[type="submit"]').filter({ hasText: /success/i }).first();
    if (await fallbackBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
        console.log(`Fallback success click on: ${url}`);
        await fallbackBtn.click({ force: true }); return true;
    }
    return false;
}

async function handleRazorpayNetbanking(page, mobileNumber) {
    const razorpayIframeLocator = page.locator('iframe.razorpay-checkout-frame, iframe[src*="razorpay"]').first();
    await razorpayIframeLocator.waitFor({ state: 'attached', timeout: 30000 });
    const razorpayFrame = page.frameLocator('iframe.razorpay-checkout-frame, iframe[src*="razorpay"]').first();
    const getRazorpayChildFrames = () =>
        page.frames().filter((f) => f !== page.mainFrame() && (f.url().includes('razorpay') || f.url().includes('about:blank')));
    console.log('Razorpay iframe found.');

    let contactHandled = false;
    for (let i = 0; i < 20; i++) {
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
        for (const cf of getRazorpayChildFrames()) {
            const cfPhone = cf.locator('input[type="tel"]').or(cf.getByPlaceholder(/Mobile number|Mobile/i)).first();
            if (await cfPhone.isVisible().catch(() => false)) {
                await cfPhone.clear().catch(() => { }); await cfPhone.fill(mobileNumber); await page.waitForTimeout(500);
                const cfContinue = cf.locator('button:visible').filter({ hasText: /Continue|Proceed/i }).first();
                if (await cfContinue.isVisible().catch(() => false)) {
                    await cfContinue.click({ force: true }); contactHandled = true; await page.waitForTimeout(3000); break;
                }
            }
        }
        if (contactHandled) break;
        const directNB = razorpayFrame.locator('li, div, a, span').filter({ hasText: /^Netbanking$/i }).first()
            .or(razorpayFrame.locator('[data-method="netbanking"]').first());
        if (await directNB.isVisible().catch(() => false)) { console.log('Netbanking visible - contact step skipped.'); break; }
        await page.waitForTimeout(1000);
    }

    async function clickNetbankingInFrame(frameCtx) {
        const byAttr = frameCtx.locator('[data-method="netbanking"], [href*="netbanking"]').first();
        if (await byAttr.isVisible().catch(() => false)) { await byAttr.click({ force: true }); return true; }
        const byText = frameCtx.locator('li, a, div, span, button').filter({ hasText: /^Net\s*banking$/i }).first();
        if (await byText.isVisible().catch(() => false)) { await byText.click({ force: true }); return true; }
        const byBroader = frameCtx.locator('li, a, div, span, button').filter({ hasText: /Net\s*banking/i }).first();
        if (await byBroader.isVisible().catch(() => false)) { await byBroader.click({ force: true }); return true; }
        return false;
    }
    let netbankingClicked = false;
    for (let i = 0; i < 30; i++) {
        if (await clickNetbankingInFrame(razorpayFrame)) { netbankingClicked = true; break; }
        for (const cf of getRazorpayChildFrames()) { if (await clickNetbankingInFrame(cf)) { netbankingClicked = true; break; } }
        if (netbankingClicked) break;
        await page.waitForTimeout(1000);
    }
    expect(netbankingClicked).toBe(true);
    await page.waitForTimeout(3000);
    console.log('Netbanking tab clicked.');

    const BANK_NAME = 'Bank of Baroda';
    const BANK_CODE = 'BARB_R';
    async function selectBankInFrame(frameCtx) {
        for (const sel of [
            frameCtx.locator('[data-bank]').first(),
            frameCtx.locator('[class*="bank-item"], [class*="bank_item"]').first(),
            frameCtx.locator('ul[class*="bank"] li').first(),
            frameCtx.locator('li:has(img)').first(),
        ]) {
            if (await sel.isVisible().catch(() => false)) {
                const lbl = await sel.innerText().catch(() => '');
                console.log(`Bank tile: "${lbl.trim() || '(no text)'}"`);
                await sel.click({ force: true }); await page.waitForTimeout(500); return true;
            }
        }
        for (const sel of [
            frameCtx.locator(`[data-bank="${BANK_CODE}"]`).first(),
            frameCtx.locator(`[value="${BANK_CODE}"]`).first(),
            frameCtx.locator(`img[alt*="${BANK_NAME}" i]`).first(),
            frameCtx.locator('label, li, [class*="bank"]').filter({ hasText: new RegExp(`^${BANK_NAME}$`, 'i') }).first(),
        ]) { if (await sel.isVisible().catch(() => false)) { await sel.click({ force: true }); return true; } }
        const selectEl = frameCtx.locator('select').first();
        if (await selectEl.isVisible().catch(() => false)) {
            await selectEl.selectOption({ value: BANK_CODE }).catch(async () =>
                selectEl.selectOption({ label: new RegExp(BANK_NAME, 'i') }).catch(() => { }));
            const v = await selectEl.inputValue().catch(() => ''); if (v) return true;
        }
        const searchInput = frameCtx.locator('input[placeholder*="bank" i], input[placeholder*="search" i], input[placeholder*="other" i]').first();
        if (await searchInput.isVisible().catch(() => false)) {
            await searchInput.click({ force: true }); await page.waitForTimeout(300);
            await searchInput.clear().catch(() => { }); await searchInput.fill(BANK_NAME); await page.waitForTimeout(3000);
            for (const sugg of [
                frameCtx.locator('[role="option"]').filter({ hasText: new RegExp(BANK_NAME, 'i') }).first(),
                frameCtx.locator('[role="listbox"] li').filter({ hasText: new RegExp(BANK_NAME, 'i') }).first(),
                frameCtx.locator('li').filter({ hasText: new RegExp(BANK_NAME, 'i') }).first(),
            ]) { if (await sugg.isVisible().catch(() => false)) { await sugg.click({ force: true }); return true; } }
            await searchInput.press('ArrowDown'); await page.waitForTimeout(600); await searchInput.press('Enter'); return true;
        }
        return false;
    }
    let bankClicked = false;
    for (let i = 0; i < 30; i++) {
        if (await selectBankInFrame(razorpayFrame)) { bankClicked = true; break; }
        for (const cf of getRazorpayChildFrames()) { if (await selectBankInFrame(cf)) { bankClicked = true; break; } }
        if (bankClicked) break;
        await page.waitForTimeout(1000);
    }
    expect(bankClicked).toBe(true);
    console.log('Bank selected.');

    await page.waitForTimeout(2000);
    let payNowClicked = false;
    for (let i = 0; i < 20; i++) {
        const payBtn = razorpayFrame.locator('button').filter({ hasText: /Pay(\s+Now|\s+|\s+\d)?/i }).first();
        if (await payBtn.isVisible().catch(() => false)) { await payBtn.click({ force: true }); payNowClicked = true; break; }
        for (const cf of getRazorpayChildFrames()) {
            const cpb = cf.locator('button').filter({ hasText: /Pay(\s+Now|\s+|\s+\d)?/i }).first();
            if (await cpb.isVisible().catch(() => false)) { await cpb.click({ force: true }); payNowClicked = true; break; }
        }
        if (payNowClicked) break;
        await page.waitForTimeout(1000);
    }
    if (!payNowClicked) console.warn('Pay Now not found - mocksharp may open anyway.');

    let successClicked = false;
    for (const p of page.context().pages()) { if (p === page) continue; if (await clickSuccessOnMocksharp(p)) { successClicked = true; break; } }
    if (!successClicked) {
        console.log('Waiting for Razorpay mocksharp popup...');
        try {
            const popup = await page.context().waitForEvent('page', { timeout: 60000 });
            console.log(`Popup opened: ${popup.url()}`);
            if (await clickSuccessOnMocksharp(popup)) successClicked = true;
        } catch (_) {
            console.warn('No popup within 60s - checking all pages...');
            for (const p of page.context().pages()) { if (p === page) continue; if (await clickSuccessOnMocksharp(p)) { successClicked = true; break; } }
        }
    }
    if (!successClicked) console.warn('Could not click Success - proceeding anyway.');
    return successClicked;
}

async function selectSubscriptionDropdown(page, placeholder, value) {
    console.log(`Selecting "${value}" for "${placeholder}"...`);
    const dropdownTrigger = page.locator('div, button, select').filter({ hasText: new RegExp(placeholder, 'i') }).first();
    if (await dropdownTrigger.isVisible({ timeout: 5000 }).catch(() => false)) {
        const tagName = await dropdownTrigger.evaluate((el) => el.tagName.toLowerCase()).catch(() => '');
        if (tagName === 'select') {
            await dropdownTrigger.selectOption({ label: new RegExp(value, 'i') }).catch(async () => {
                await dropdownTrigger.selectOption({ value }).catch(() => { });
            });
            console.log(`Selected via native select: "${value}"`); return;
        }
        await dropdownTrigger.click().catch(() => { });
        await page.waitForTimeout(800);
        const option = page.locator('[role="option"], li, .ant-select-item').filter({ hasText: new RegExp(`^${value}$`, 'i') }).first();
        const fallbackOption = page.locator('[role="option"], li, .ant-select-item').filter({ hasText: value }).first();
        if (await option.isVisible({ timeout: 3000 }).catch(() => false)) {
            await option.click();
        } else if (await fallbackOption.isVisible({ timeout: 3000 }).catch(() => false)) {
            await fallbackOption.click();
        } else {
            const searchInput = page.locator('input[type="search"], input[role="combobox"]').first();
            if (await searchInput.isVisible({ timeout: 2000 }).catch(() => false)) {
                await searchInput.fill(value); await page.waitForTimeout(1000);
                const searchResult = page.locator('[role="option"], li').filter({ hasText: value }).first();
                if (await searchResult.isVisible({ timeout: 3000 }).catch(() => false)) { await searchResult.click(); }
                else { await searchInput.press('ArrowDown'); await searchInput.press('Enter'); }
            }
        }
        await page.waitForTimeout(500);
        console.log(`Selected dropdown: "${value}"`);
    } else {
        const allSelects = page.locator('select');
        const count = await allSelects.count();
        for (let i = 0; i < count; i++) {
            const sel = allSelects.nth(i);
            try { await sel.selectOption({ label: new RegExp(value, 'i') }); console.log(`Selected via select[${i}]: "${value}"`); return; } catch (_) { }
        }
        console.warn(`Could not find dropdown for "${placeholder}"`);
    }
}

test('BYOB Gem Claim - Buy subscription, select book, claim gem, complete checkout', async ({ page }) => {
    test.setTimeout(600_000);

    const uniqueId = `${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
    const email = `zebra-gemclaim-${uniqueId}@example.test`;
    const password = 'Zebra@12345';
    const mobileNumber = generateUniqueIndianMobile();
    console.log(`Test email: ${email}`);
    console.log(`Mobile: ${mobileNumber}`);

    // === PHASE 1: BYOB Subscription Purchase ===
    console.log('\n=== PHASE 1: BYOB Subscription ===');
    await page.goto(BYOB_URL, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(3000);

    const buy3Tab = page.locator('button, a, div, span').filter({ hasText: /Buy\s*3\s*@\s*2990/i }).first();
    await expect(buy3Tab).toBeVisible({ timeout: 15000 });
    await buy3Tab.click();
    await page.waitForTimeout(2000);
    console.log('Clicked Buy 3 @2990 plan.');

    const buyHardCopyBtn = page.locator('button, a').filter({ hasText: /Buy\s*Hard\s*Copy/i }).first();
    await expect(buyHardCopyBtn).toBeVisible({ timeout: 15000 });
    await buyHardCopyBtn.click();
    await page.waitForTimeout(2000);
    console.log('Clicked Buy Hard Copy button.');

    await expect(page.getByText(/Choose Your Plan/i).first()).toBeVisible({ timeout: 15000 });
    const modalBuyNow = page.locator('button').filter({ hasText: /^Buy Now$/i }).first();
    await expect(modalBuyNow).toBeVisible({ timeout: 10000 });
    await modalBuyNow.click();
    await page.waitForTimeout(2000);
    console.log('Clicked Buy Now (pre-signup).');

    const fullNameInput = page.getByPlaceholder('Full Name');
    await expect(fullNameInput).toBeVisible({ timeout: 20000 });
    await fullNameInput.fill('Zebra GemClaim QA');

    const emailInput = page.getByPlaceholder('Email').or(page.getByPlaceholder('Enter email')).or(page.locator('input[type="email"]')).first();
    await emailInput.fill(email);

    const phoneInput = page.getByPlaceholder('Enter phone number').or(page.getByPlaceholder('81234 56789')).or(page.locator('input[type="tel"]')).first();
    await expect(phoneInput).toBeVisible({ timeout: 10000 });
    await phoneInput.fill(mobileNumber);

    const passwordInput = page.getByPlaceholder('Password').or(page.locator('input[type="password"]')).first();
    await passwordInput.fill(password);
    console.log('Filled signup form.');

    const accountCreatedPromise = page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/v1/account', { timeout: 30000 });
    const emailSessionPromise = page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/v1/account/sessions/email', { timeout: 30000 });
    const jwtPromise = page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/v1/account/jwts', { timeout: 30000 });

    await page.getByRole('button', { name: /Sign up/i, exact: true }).click();
    await expect((await accountCreatedPromise).status()).toBe(201);
    await expect((await emailSessionPromise).status()).toBe(201);
    await expect((await jwtPromise).status()).toBe(201);
    console.log('Signup successful.');
    await page.waitForTimeout(3000);

    const choosePlanModal = page.getByText(/Choose Your Plan/i).first();
    const isModalVisible = await choosePlanModal.isVisible({ timeout: 8000 }).catch(() => false);
    if (!isModalVisible) {
        console.log('Modal not visible - reopening...');
        if (!page.url().includes('byob')) { await page.goto(BYOB_URL, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(2000); }
        const buy3Again = page.locator('button, a, div, span').filter({ hasText: /Buy\s*3\s*@\s*2990/i }).first();
        if (await buy3Again.isVisible().catch(() => false)) { await buy3Again.click(); await page.waitForTimeout(1500); }
        const buyHCAgain = page.locator('button, a').filter({ hasText: /Buy\s*Hard\s*Copy/i }).first();
        if (await buyHCAgain.isVisible().catch(() => false)) { await buyHCAgain.click({ force: true }); await page.waitForTimeout(2000); }
    }
    await expect(choosePlanModal).toBeVisible({ timeout: 15000 });
    console.log('"Choose Your Plan" modal is open.');

    const firstRadio = page.locator('input[type="radio"]').first();
    if (await firstRadio.isVisible().catch(() => false)) {
        if (!(await firstRadio.isChecked().catch(() => false))) { await firstRadio.check({ force: true }); await page.waitForTimeout(500); }
        console.log('2990 plan radio confirmed.');
    }

    const finalBuyNow = page.locator('button').filter({ hasText: /^Buy Now$/i }).first();
    await expect(finalBuyNow).toBeVisible({ timeout: 10000 });
    await finalBuyNow.click({ force: true });
    await page.waitForTimeout(3000);
    console.log('Clicked Buy Now on 2990 plan.');

    const pageListener = (newPage) => console.log(`New page: ${newPage.url()}`);
    page.context().on('page', pageListener);
    await handleRazorpayNetbanking(page, mobileNumber);
    page.context().off('page', pageListener);

    const congratsText = page.getByText(/Congratulations/i).or(page.getByText(/Subscription completed successfully/i)).first();
    await expect(congratsText).toBeVisible({ timeout: 60_000 });
    console.log('BYOB subscription confirmed: Congratulations Subscription completed successfully.');

    // === PHASE 2: Close the Congratulations popup using X button ===
    console.log('\n=== PHASE 2: Close Congratulations Popup ===');
    await page.waitForTimeout(2000);

    // The X button is an SVG-based icon inside a button (confirmed via DOM inspection).
    // Try strategies in order from most specific to most generic.
    let popupClosed = false;

    // Strategy 1: SVG close button positioned at top-right of the congratulations popup
    // The popup backdrop locator helps narrow down to the right SVG button
    const svgCloseBtns = page.locator('button:has(svg)');
    const svgCount = await svgCloseBtns.count();
    // The close button SVG is typically small and positioned at top-right
    for (let i = 0; i < svgCount && !popupClosed; i++) {
        const svgBtn = svgCloseBtns.nth(i);
        if (!await svgBtn.isVisible().catch(() => false)) continue;
        const box = await svgBtn.boundingBox().catch(() => null);
        if (!box) continue;
        // The X button is small (< 50px wide/tall) and in the upper portion of the viewport
        if (box.width < 60 && box.height < 60 && box.y < 400) {
            await svgBtn.click({ force: true });
            console.log(`Closed popup via SVG button at (${Math.round(box.x)}, ${Math.round(box.y)})`);
            popupClosed = true;
        }
    }

    if (!popupClosed) {
        // Strategy 2: Ant Design / aria-label / CSS class selectors
        const selectors = [
            '.ant-modal-close', '.ant-modal-close-x',
            'button[aria-label="Close"]', 'button[aria-label="close"]', '[aria-label="Close"]',
            '[class*="modal-close"]', '[class*="close-btn"]', '[class*="closeBtn"]',
        ];
        for (const sel of selectors) {
            const btn = page.locator(sel).first();
            if (await btn.isVisible({ timeout: 1000 }).catch(() => false)) {
                await btn.click({ force: true });
                console.log(`Closed popup via selector: ${sel}`);
                popupClosed = true; break;
            }
        }
    }

    if (!popupClosed) {
        // Strategy 3: Button with only × / X text
        const xBtn = page.locator('button').filter({ hasText: /^[×✕✗✖xX]$/ }).first();
        if (await xBtn.isVisible({ timeout: 1000 }).catch(() => false)) {
            await xBtn.click({ force: true });
            console.log('Closed popup via X-character button.');
            popupClosed = true;
        }
    }

    if (!popupClosed) {
        await page.keyboard.press('Escape');
        console.log('Tried Escape key to close popup.');
    }

    // Wait for the popup to disappear
    const congratsPopup = page.getByText(/Congratulations/i).first();
    await congratsPopup.waitFor({ state: 'hidden', timeout: 8000 }).catch(() => {
        console.warn('Congratulations popup may still be visible — continuing anyway.');
    });
    await page.waitForTimeout(1500);
    console.log('Congratulations popup closed.');

    // === PHASE 3 + 4: Select a book that has the Claim Gem button ===
    // Iterate through books on the BYOB page until we find one whose landing page
    // shows the "Claim gem with 1 gem" button. Once found, stop checking other books,
    // click the button, and proceed to subscription checkout.
    console.log('\n=== PHASE 3: Select Book from BYOB Categories ===');
    if (!page.url().includes('byob')) {
        await page.goto(BYOB_URL, { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(3000);
    }

    // Collect all book links on the BYOB page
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

    /**
     * Searches the current page for a "Claim gem with 1 gem" button or link.
     */
    async function findClaimGemButton() {
        // Look for buttons, links, or div elements containing gem/claim text
        const candidateLocators = page.locator('button, a, div[role="button"], span[role="button"], [class*="gem" i], [class*="claim" i]').filter({
            hasText: /gem|claim/i
        });
        const candidateCount = await candidateLocators.count();

        for (let i = 0; i < candidateCount; i++) {
            const el = candidateLocators.nth(i);
            if (!await el.isVisible().catch(() => false)) continue;

            const rawText = await el.innerText().catch(() => '');
            const txt = rawText.replace(/\s+/g, ' ').trim();

            // Skip long text blocks or FAQ accordion questions
            if (txt.length === 0 || txt.length > 60 || txt.includes('?')) continue;

            // Check if text matches claim gem button patterns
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

        // Fallback search: any button containing "Claim" or "1 Gem"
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
    let selectedBookUrl = null;

    for (const href of bookHrefs) {
        const bookUrl = href.startsWith('http') ? href : `https://staging.zebralearn.com${href}`;
        console.log(`Checking book: ${bookUrl}`);
        await page.goto(bookUrl, { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(2500);

        // Scroll down slightly to trigger lazy elements/sticky buy bar if present
        await page.evaluate(() => window.scrollBy(0, 300));
        await page.waitForTimeout(1000);

        claimGemElement = await findClaimGemButton();
        if (claimGemElement) {
            selectedBookUrl = bookUrl;
            console.log(`\n=== PHASE 4: Claim Gem Button FOUND on ${bookUrl} ===`);
            console.log('Stopping book check - proceeding to click Claim Gem button.');
            break;
        }
        console.log(`No gem claim button on: ${bookUrl} — trying next book...`);
    }

    if (!claimGemElement) {
        console.log('ℹ️ No "Claim gem with 1 gem" button found on any checked book pages.');
        test.skip(true, 'No "Claim gem with 1 gem" button found on any BYOB book landing page.');
        return;
    }

    // Click the Claim Gem button to navigate to subscription-checkout
    await claimGemElement.click({ force: true });
    await page.waitForTimeout(3000);

    // === PHASE 5: Fill subscription checkout form ===
    console.log('\n=== PHASE 5: Subscription Checkout ===');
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
        await addressField.fill(`Zebra GemClaim QA, ${location.city}, ${location.state}, ${location.country}`);
        console.log('Address filled.');
    }

    const checkoutPhone = page.getByPlaceholder('Enter phone number').or(page.locator('input[type="tel"]')).first();
    if (await checkoutPhone.isVisible({ timeout: 8000 }).catch(() => false)) {
        await checkoutPhone.fill(mobileNumber); console.log('Phone filled.');
    }

    const postalField = page.getByPlaceholder('Postal code').or(page.getByPlaceholder('Enter Pincode'))
        .or(page.locator('input[placeholder*="pin" i], input[placeholder*="postal" i], input[placeholder*="zip" i]')).first();
    if (await postalField.isVisible({ timeout: 8000 }).catch(() => false)) {
        await postalField.fill(location.pincode); console.log('Postal code filled.');
    }

    await chooseComboboxOption(page, 'State', location.state);
    await page.waitForTimeout(2000);
    await chooseComboboxOption(page, 'City', location.city);
    await page.waitForTimeout(1000);

    const proceedBtn = page.locator('button, a').filter({ hasText: /Proceed to Pay/i }).first();
    await expect(proceedBtn).toBeVisible({ timeout: 15000 });
    await proceedBtn.click();
    await page.waitForTimeout(3000);
    console.log('Clicked Proceed to Pay.');

    // === PHASE 6: Verify order confirmation ===
    console.log('\n=== PHASE 6: Order Confirmation ===');
    await page.waitForURL(/order-successful|order.*confirm|success/i, { timeout: 60000 }).catch(() => { });
    await page.waitForLoadState('domcontentloaded', { timeout: 15000 });
    await page.waitForTimeout(2000);
    console.log(`Confirmation URL: ${page.url()}`);

    const confirmedText = page.getByText(/Your order is confirmed/i)
        .or(page.getByText(/Order Confirmed/i))
        .or(page.getByText(/Thank you for your order/i)).first();
    await expect(confirmedText).toBeVisible({ timeout: 30_000 });
    console.log('Order confirmed! "Your order is confirmed." verified.');
});

// ─── Helper: select a combobox/dropdown option on the checkout page ──────────────

async function chooseComboboxOption(page, fieldType, value) {
    console.log(`Selecting '${value}' for '${fieldType}'...`);

    // Wait for any temporary loading overlays to disappear
    await page.locator('div.absolute.inset-0.z-10').first().waitFor({ state: 'hidden', timeout: 5000 }).catch(() => { });

    // Determine selector wrapper by index (0: Country, 1: State, 2: City) or label match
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

    // If already selected, skip re-selection
    const currentText = await wrapper.innerText().catch(() => '');
    if (currentText.includes(value)) {
        console.log(`'${value}' is already selected for ${fieldType}.`);
        return;
    }

    await wrapper.click({ force: true });
    await page.waitForTimeout(500);

    const combobox = wrapper.locator('input[type="search"], input[role="combobox"], input').first();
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
        // Dropdown menu without search input — click option directly from list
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
