// Open the page, let the twin compile and run, then calibrate in step ④ and check a new error-table row.
import {test, expect} from '@playwright/test';

test('simulate, then calibrate: the page compiles and runs Modelica end to end', async ({page}) => {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });

  await page.goto('#/simulate');
  await expect(page.locator('#version')).toContainText('Rumoca 0.10.3');
  // The furnace runs on load: wait for the run to finish and the coverage chart to fill.
  await expect(page.locator('#summary')).toContainText('%', {timeout: 300_000});
  await expect(page.locator('#run')).toHaveText('Run', {timeout: 300_000});
  await expect(page.locator('#stepper a[data-step=simulate]')).toHaveClass(/done/);
  const coverage = Number((await page.locator('#summary .stat b').first().textContent()).replace(/[^\d.]/g, ''));
  expect(coverage).toBeGreaterThan(50);

  await page.goto('#/compare');
  await page.locator('#replay').click();
  await expect(page.locator('#errors tr')).toHaveCount(2, {timeout: 120_000}); // header + DFT prior
  await page.goto('#/calibrate');
  await page.locator('#calibrate').click();
  await expect(page.locator('#errors tr')).toHaveCount(3, {timeout: 180_000}); // + calibrated
  await expect(page.locator('#errors')).toContainText('Calibrated');
  expect(errors).toEqual([]);
});
