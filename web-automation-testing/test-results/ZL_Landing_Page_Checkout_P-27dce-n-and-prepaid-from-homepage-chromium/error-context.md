# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: ZL_Landing_Page_Checkout_Prepaid.spec.js >> Buy the COO Playbook with coupon and prepaid from homepage
- Location: web-automation-testing\tests\ZL_Landing_Page_Checkout_Prepaid.spec.js:130:1

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator:  getByText(/Your order is confirmed|Order Confirmed|Thank you for your order/i)
Expected: visible
Received: undefined

```

# Test source

```ts
  417 |         if (bankClicked) break;
  418 |         console.log(`Bank not found yet, attempt ${i + 1}/30`);
  419 |         await page.waitForTimeout(1000);
  420 |     }
  421 | 
  422 |     expect(bankClicked).toBe(true);
  423 | 
  424 |     await page.waitForTimeout(2000);
  425 |     let payNowClicked = false;
  426 |     for (let i = 0; i < 20; i++) {
  427 |         const payBtn = razorpayFrame.locator('button').filter({ hasText: /Pay(\s+Now|\s+₹|\s+\d)?/i }).first();
  428 |         if (await payBtn.isVisible().catch(() => false)) {
  429 |             await payBtn.click({ force: true });
  430 |             payNowClicked = true;
  431 |             break;
  432 |         }
  433 | 
  434 |         for (const childFrame of getRazorpayChildFrames()) {
  435 |             const childPayBtn = childFrame.locator('button').filter({ hasText: /Pay(\s+Now|\s+₹|\s+\d)?/i }).first();
  436 |             if (await childPayBtn.isVisible().catch(() => false)) {
  437 |                 await childPayBtn.click({ force: true });
  438 |                 payNowClicked = true;
  439 |                 break;
  440 |             }
  441 |         }
  442 | 
  443 |         if (payNowClicked) break;
  444 |         await page.waitForTimeout(1000);
  445 |     }
  446 | 
  447 |     if (!payNowClicked) {
  448 |         console.warn('Pay Now not found, proceeding anyway.');
  449 |     }
  450 | 
  451 |     let successClicked = false;
  452 |     async function clickSuccessOnMocksharp(p) {
  453 |         try {
  454 |             await p.waitForLoadState('domcontentloaded', { timeout: 10000 });
  455 |         } catch (error) { }
  456 | 
  457 |         const url = p.url();
  458 |         if (!url.includes('mocksharp') && !url.includes('razorpay') && !url.includes('bank')) return false;
  459 | 
  460 |         const btn = p.locator('button').filter({ hasText: /^Success$/i }).first();
  461 |         if (await btn.isVisible({ timeout: 5000 }).catch(() => false)) {
  462 |             console.log(`Clicked green "Success" on: ${url}`);
  463 |             await btn.click({ force: true });
  464 |             return true;
  465 |         }
  466 | 
  467 |         const fallback = p.locator('button, a, input[type="submit"]').filter({ hasText: /success/i }).first();
  468 |         if (await fallback.isVisible({ timeout: 3000 }).catch(() => false)) {
  469 |             console.log(`Fallback success click on: ${url}`);
  470 |             await fallback.click({ force: true });
  471 |             return true;
  472 |         }
  473 | 
  474 |         return false;
  475 |     }
  476 | 
  477 |     for (let i = 0; i < 30 && !successClicked; i++) {
  478 |         for (const p of page.context().pages()) {
  479 |             if (p === page) continue;
  480 |             if (await clickSuccessOnMocksharp(p)) {
  481 |                 successClicked = true;
  482 |                 break;
  483 |             }
  484 |         }
  485 | 
  486 |         if (!successClicked) {
  487 |             const newPage = await page.context().waitForEvent('page', { timeout: 1500 }).catch(() => null);
  488 |             if (newPage) {
  489 |                 await newPage.waitForURL(/mocksharp|razorpay/, { timeout: 10000 }).catch(() => { });
  490 |                 if (await clickSuccessOnMocksharp(newPage)) {
  491 |                     successClicked = true;
  492 |                 }
  493 |             }
  494 |         }
  495 | 
  496 |         if (!successClicked) {
  497 |             console.log(`Waiting for mocksharp page... attempt ${i + 1}/30`);
  498 |         }
  499 |     }
  500 | 
  501 |     if (!successClicked) {
  502 |         console.warn('Could not click Success, proceeding anyway.');
  503 |     }
  504 | 
  505 |     page.context().off('page', pageListener);
  506 | 
  507 |     if (popupPage) {
  508 |         await popupPage.waitForLoadState('domcontentloaded').catch(() => { });
  509 |     }
  510 | 
  511 |     await page.waitForFunction(
  512 |         () => window.location.href.includes('order') || window.location.href.includes('successful'),
  513 |         { timeout: 60000 },
  514 |     ).catch(() => { });
  515 | 
  516 |     const confirmedText = page.getByText(/Your order is confirmed|Order Confirmed|Thank you for your order/i);
> 517 |     await expect(confirmedText).toBeVisible({ timeout: 60_000 });
      |                                 ^ Error: expect(locator).toBeVisible() failed
  518 |     console.log('Order confirmation verified successfully on staging.zebralearn.com!');
  519 | });
  520 | 
```