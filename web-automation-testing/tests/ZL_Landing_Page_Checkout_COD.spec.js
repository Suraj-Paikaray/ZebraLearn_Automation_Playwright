const { test, expect } = require('@playwright/test');

const HOME_URL = 'https://staging.zebralearn.com/';
const COO_PLAYBOOK_HREF_PART = 'the-coo-playbook';
const COUPON_CODE = 'SURAJAUTO';
const ACTIVE_COUNTRIES_URL = 'https://store.zebralearn.com/api/v4/active-countries';
const STATES_BY_COUNTRY_URL = 'https://store.zebralearn.com/api/v4/states-by-country';
const CITIES_BY_STATE_URL = 'https://store.zebralearn.com/api/v4/cities-by-state';

test.use({ headless: false });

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

async function getRandomIndiaLocation() {
    const countries = await fetchJson(ACTIVE_COUNTRIES_URL);
    const india = countries.find((country) => country.name === 'India') || countries[0];

    const statesResponse = await fetchJson(`${STATES_BY_COUNTRY_URL}/${india.id}`);
    const states = statesResponse.data || [];
    if (!states.length) {
        throw new Error(`No states returned for country ${india.name}`);
    }

    const state = pickRandomItem(states);
    const citiesResponse = await fetchJson(`${CITIES_BY_STATE_URL}/${state.id}`);
    const cities = citiesResponse.data || [];
    if (!cities.length) {
        throw new Error(`No cities returned for state ${state.name}`);
    }

    const city = pickRandomItem(cities);
    const pincode = String(100000 + Math.floor(Math.random() * 900000));

    return {
        country: india.name,
        state: state.name,
        city: city.name,
        pincode,
    };
}

async function chooseComboboxOption(page, fieldType, value) {
    console.log(`Selecting '${value}' for '${fieldType}'...`);

    // Wait for any temporary loading overlays to disappear
    await page.locator('div.absolute.inset-0.z-10').first().waitFor({ state: 'hidden', timeout: 5000 }).catch(() => { });

    // Determine selector wrapper by index (0: Country, 1: State, 2: City) or label match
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

    // If already selected (e.g. India), skip re-selection
    const currentText = await wrapper.innerText();
    if (currentText.includes(value)) {
        console.log(`'${value}' is already selected for ${fieldType}.`);
        return;
    }

    const combobox = wrapper.locator('input[type="search"]');

    // Click wrapper to open dropdown menu
    await wrapper.click();
    await page.waitForTimeout(500);

    // Type target value
    await combobox.fill(value);
    await page.waitForTimeout(1000);

    // Match dropdown option
    const listboxId = await combobox.getAttribute('aria-controls');
    const listbox = listboxId ? page.locator(`#${listboxId}`) : page.locator('div[role="listbox"], div.checkout-v2-select-dropdown');

    const option = listbox.locator(`[role="option"]`).filter({ hasText: new RegExp(`^${value}$`, 'i') }).first();
    const fallbackOption = listbox.locator(`[role="option"]`).filter({ hasText: value }).first();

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

test('Buy the COO Playbook with coupon and COD from homepage', async ({ page }) => {
    test.setTimeout(120_000);
    const uniqueId = `${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
    const email = `zebra-playwright-${uniqueId}@example.test`;
    const password = 'Zebra@12345';

    console.log('Navigating to homepage...');
    await page.goto(HOME_URL, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(2500);

    console.log('Searching for COO...');
    await page.locator('input').first().fill('COO');
    await page.waitForTimeout(2000);

    const cooResult = page.locator(`a[href*="${COO_PLAYBOOK_HREF_PART}"]`).first();
    await expect(cooResult).toBeVisible();
    await cooResult.click();

    await expect(page).toHaveURL(new RegExp(COO_PLAYBOOK_HREF_PART));
    await page.getByRole('button', { name: /Hardcopy \+ Digital/i }).click();
    await page.waitForURL(/\/cart\//);
    await page.waitForTimeout(2000);

    await normalizeCartQuantity(page, 1);

    await page.getByPlaceholder('Enter your coupon code').first().fill(COUPON_CODE);
    await page.locator('button:visible').filter({ hasText: 'APPLY' }).first().click();
    await page.waitForTimeout(2000);

    await expect(page.locator('body')).toContainText(`Coupon Applied (${COUPON_CODE})`);

    await Promise.all([
        page.waitForURL(/checkout-v2/),
        page.locator('button:visible').filter({ hasText: 'Proceed to Checkout' }).first().click(),
    ]);

    await page.waitForTimeout(2000);

    console.log('Filling form fields...');
    await page.getByPlaceholder('Full Name').first().fill('Homeland testing');
    await page.getByPlaceholder('Phone Number').first().fill('9876543210');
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

    console.log('Selecting Cash On Delivery...');
    const codOption = page.locator('input[value="cod"]').first();
    await expect(codOption).toBeVisible();
    await codOption.check();
    await page.waitForTimeout(1000);

    console.log('Proceeding to Pay...');
    const visiblePay = page.locator('button:visible').filter({ hasText: 'Proceed to Pay' }).first();
    await expect(visiblePay).toBeVisible();
    await visiblePay.click();

    console.log('Waiting for order confirmation...');
    await expect(page.getByText('Your order is confirmed.')).toBeVisible({ timeout: 30_000 });
    console.log('Order confirmation verified successfully!');
});
