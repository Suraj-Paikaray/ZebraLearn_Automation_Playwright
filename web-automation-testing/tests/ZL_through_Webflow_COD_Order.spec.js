const { test, expect } = require('@playwright/test');

const LAUNCHPAD_URL = 'https://staging.zebralearn.com/launchpad?add-to-cart=73647&buy_now=true&_gl=1*hh16d*_gcl_au*MzQ4MDA5MjA2LjE3ODU5MTQyMTc.*_ga*MTIxNDI5MTgxNy4xNzg1OTE0MjE3*_ga_21G196HESG*czE3ODU5MTQyMTckbzEkZzEkdDE3ODU5MTQyNjgkajkkbDAkaDgxMzgzNDEwMA..*_fplc*JTJGd1N4MnpldjhrciUyRlo4eVk5ODUycHJsbkVOZG1FQmNaTHRnOVpqeVFCTEM1M040M29kbUxENTlGem9DRkdFamhzbGU5REZRczUyUkI5aGtPRGk1QmlVMGhyNEUzNG9vZURYJTJGJTJGUFd1d0JROE1MNHNPNmhGRVNHQlhrdXd0T2clM0QlM0Q.';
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

  // Wait for any overlay to disappear
  await page.locator('div.absolute.inset-0.z-10').first().waitFor({ state: 'hidden', timeout: 5000 }).catch(() => {});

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
  const listbox = listboxId ? page.locator(`#${listboxId}`) : page.locator('div[role="listbox"], div.checkout-v2-select-dropdown');
  
  const option = listbox.locator(`[role="option"]`).filter({ hasText: new RegExp(`^${value}$`, 'i') }).first();
  const fallbackOption = listbox.locator(`[role="option"]`).filter({ hasText: value }).first();

  if (await option.isVisible().catch(() => false)) {
    await option.click();
  } else if (await fallbackOption.isVisible().catch(() => false)) {
    await fallbackOption.click();
  } else {
    console.log(`Option locator not directly clicked for ${value}, using ArrowDown + Enter`);
    await combobox.press('ArrowDown');
    await combobox.press('Enter');
  }

  await page.waitForTimeout(500);
  console.log(`Successfully selected '${value}' for ${fieldType}. Selector text: "${(await wrapper.innerText()).trim()}"`);
}

test('Complete checkout journey via launchpad webflow link', async ({ page }) => {
  test.setTimeout(120_000);
  const uniqueId = `${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
  const email = `zebra-playwright-${uniqueId}@example.test`;
  const password = 'Zebra@12345';

  console.log('Navigating to launchpad URL...');
  await page.goto(LAUNCHPAD_URL, { waitUntil: 'domcontentloaded' });
  
  console.log('Waiting for redirection to checkout page...');
  await page.waitForURL(/checkout-v2/, { timeout: 30000 });
  await page.waitForTimeout(3000);

  console.log('Checking coupon application on checkout-v2...');
  const couponInput = page.getByPlaceholder(/coupon/i).first();
  if (await couponInput.isVisible().catch(() => false)) {
    console.log('Filling coupon code...');
    await couponInput.fill(COUPON_CODE);
    const applyBtn = page.locator('button:visible').filter({ hasText: /apply/i }).first();
    if (await applyBtn.isVisible().catch(() => false)) {
      await applyBtn.click();
      await page.waitForTimeout(2000);
    }
  } else {
    console.log('Coupon input directly not visible or already applied, looking for coupon toggle/button...');
    const couponToggle = page.locator('text=/have a coupon/i, text=/apply coupon/i').first();
    if (await couponToggle.isVisible().catch(() => false)) {
      await couponToggle.click();
      await page.waitForTimeout(1000);
      if (await couponInput.isVisible().catch(() => false)) {
        await couponInput.fill(COUPON_CODE);
        const applyBtn = page.locator('button:visible').filter({ hasText: /apply/i }).first();
        if (await applyBtn.isVisible().catch(() => false)) {
          await applyBtn.click();
          await page.waitForTimeout(2000);
        }
      }
    }
  }

  console.log('Filling personal and shipping information...');
  await page.getByPlaceholder('Full Name').first().fill('Homeland testing');
  await page.getByPlaceholder('Phone Number').first().fill('9876543210');
  await page.getByPlaceholder('Email Address').first().fill(email);
  
  const passwordInput = page.getByPlaceholder('Create Account Password').first();
  if (await passwordInput.isVisible().catch(() => false)) {
    await passwordInput.fill(password);
  }

  const location = await getRandomIndiaLocation();
  console.log('Location generated:', location);

  await page.getByPlaceholder('Type your complete address').first().fill(
    `Homeland testing, ${location.city}, ${location.state}, ${location.country}`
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
  if (await codOption.isVisible().catch(() => false)) {
    await codOption.check();
  } else {
    // Fallback: click text or container for COD
    const codLabel = page.locator('text=/Cash on Delivery|COD/i').first();
    await codLabel.click();
  }
  await page.waitForTimeout(1000);

  console.log('Proceeding to Pay...');
  const visiblePay = page.locator('button:visible').filter({ hasText: /Proceed to Pay|Place Order|Pay Now/i }).first();
  await expect(visiblePay).toBeVisible();
  await visiblePay.click();

  console.log('Waiting for order confirmation...');
  await expect(page.getByText(/Your order is confirmed|Order Confirmed|Thank you for your order/i)).toBeVisible({ timeout: 45_000 });
  console.log('Order confirmation verified successfully!');
});
