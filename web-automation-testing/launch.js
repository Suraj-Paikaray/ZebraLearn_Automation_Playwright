const { chromium } = require('@playwright/test');

(async () => {
  // Launch browser in headed mode so you can see the browser open
  const browser = await chromium.launch({ headless: false });
  const context = await browser.newContext();
  const page = await context.newPage();

  console.log('Launching website https://staging.zebralearn.com/ ...');
  await page.goto('https://staging.zebralearn.com/');

  console.log('Website launched successfully!');
  console.log('Page Title:', await page.title());

  // Keep browser visible for 5 seconds
  await page.waitForTimeout(5000);

  await browser.close();
})();
