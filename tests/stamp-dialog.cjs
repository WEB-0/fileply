const assert = require('node:assert/strict');
const fs = require('node:fs/promises');

const dialog = '#documentDialog';
const cardButton = '[data-act=document]';
const drawButton = '#padDocuments';

async function chooseDocument(page, button, format) {
  await page.click(button);
  await page.click(dialog+' [data-format='+format+']');
  await page.locator(dialog).waitFor({ state:'hidden' });
}

async function download(page, button, format) {
  const [file] = await Promise.all([
    page.waitForEvent('download', {timeout:format === 'hwp' ? 60000 : 12000}),
    format === 'png' ? page.click(button) : chooseDocument(page,button,format)
  ]);
  assert.ok(file.suggestedFilename().endsWith('.'+format), file.suggestedFilename());
  return fs.readFile(await file.path());
}

async function checkDialog(page) {
  const pen = page.locator('.card[data-id=pen]');
  const actions = await pen.locator('.card-act button:visible').evaluateAll(items => items.map(b => b.dataset.act));
  assert.deepEqual(actions, ['copy','save','document']);
  const trigger = pen.locator(cardButton);
  assert.equal(await trigger.innerText(), await page.locator(drawButton).textContent());
  await trigger.click();
  const popup = page.locator(dialog);
  await popup.waitFor({state:'visible'});
  const formats = await popup.locator('[data-format]:visible').evaluateAll(items => items.map(b => b.dataset.format));
  assert.deepEqual(formats.sort(), ['docx','hwp','hwpx','xlsx']);
  assert.ok(await popup.evaluate(el => el.scrollWidth <= el.clientWidth+1 && el.getBoundingClientRect().width <= innerWidth));
  await page.keyboard.press('Escape');
  await popup.waitFor({state:'hidden'});
  assert.ok(await trigger.evaluate(el => el === document.activeElement));
}

async function checkBlankDrawing(page) {
  assert.ok(await page.isVisible(drawButton));
  if (await page.isEnabled(drawButton)) {
    await page.click(drawButton);
    await page.locator('#toast.on').filter({hasText:/먼저 서명|Draw a signature first/i}).waitFor();
    assert.equal(await page.isVisible(dialog), false);
  }
}

module.exports = {cardButton, drawButton, download, chooseDocument, checkDialog, checkBlankDrawing};
