/*
 *	Copyright (c) 2027 Capitol Hill Consulting (Proprietary) Limited.
 *	SPDX-License-Identifier: MIT
 *
 *	Pasting into the chat.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { asking, LABELLED, page, paste, press, requests, seen, TEXT } from './browser.mjs';

test('a paste with nothing personal in it is left alone', async () => {
	await paste('#plain', 'The report is ready.');
	assert.equal(await page.inputValue('#plain'), 'The report is ready.');
	assert.equal(await asking(), 0);
	assert.deepEqual(await seen(), ['The report is ready.']);
});

test('labels go in, and the chat never sees the details', async () => {
	await paste('#plain', TEXT);
	assert.equal(await asking(), 1);
	assert.equal(await page.inputValue('#plain'), '');
	await press(0);
	assert.equal(await page.inputValue('#plain'), LABELLED);
	assert.ok(!JSON.stringify(await seen()).includes('Jennifer'));
	assert.ok(!(await page.content()).includes('Jennifer'));
	assert.deepEqual(requests, []);
});

test('text goes in at the cursor, in place of what was selected, and undo works', async () => {
	await page.fill('#plain', 'Reply to: XX please');
	await page.evaluate(() => { const box = /** @type {HTMLTextAreaElement} */ (document.querySelector('#plain')); box.focus(); box.setSelectionRange(10, 12); });
	await page.evaluate(() => navigator.clipboard.writeText('jennifer@example.com'));
	await page.keyboard.press('ControlOrMeta+V');
	await press(0);
	assert.equal(await page.inputValue('#plain'), 'Reply to: [Email 1] please');
	await page.keyboard.press('ControlOrMeta+Z');
	assert.equal(await page.inputValue('#plain'), 'Reply to: XX please');
});

test('a rich text box takes the labels, with its own paste code or without', async () => {
	await paste('#rich', TEXT);
	await press(0);
	assert.equal((await page.locator('#rich').innerText()).replace(/\n+/g, '\n\n').trim(), LABELLED);
	await paste('#own', TEXT);
	await press(0);
	assert.equal(await page.locator('#own').textContent(), 'own:' + LABELLED);
});

test('"Paste as it is" pastes the text, and "Cancel" pastes nothing', async () => {
	await paste('#plain', TEXT);
	await press(1);
	assert.equal(await page.inputValue('#plain'), TEXT);
	await page.fill('#plain', '');
	await paste('#plain', TEXT);
	await press(2);
	assert.equal(await page.inputValue('#plain'), '');
});

test('a kind that is unticked stays', async () => {
	await paste('#plain', TEXT);
	// Back from the button to the last kind, the Social Security number.
	await page.keyboard.press('Shift+Tab');
	await page.keyboard.press('Space');
	await page.keyboard.press('Tab');
	await press(0);
	assert.equal(await page.inputValue('#plain'), 'Dear [Name 1],\n\nYour SSN 536-22-8726 is on file.');
});

test('the same person keeps the label in the next paste, and after a reload', async () => {
	await paste('#plain', 'Dear Jennifer Martinez,');
	await press(0);
	await page.reload();
	await paste('#plain', 'Dear Lindiwe Nkosi, please call Jennifer Martinez.');
	await press(0);
	assert.equal(await page.inputValue('#plain'), 'Dear [Name 2], please call [Name 1].');
});

test('a password box is left alone', async () => {
	await paste('#secret', 'jennifer@example.com');
	assert.equal(await page.inputValue('#secret'), 'jennifer@example.com');
	assert.equal(await asking(), 0);
});

test('the chat page cannot read the key or ask for a selection', async () => {
	await paste('#plain', TEXT);
	await press(0);
	assert.equal(await page.evaluate(() => typeof globalThis.chrome?.storage), 'undefined');
});

test('on any other site it does nothing', async () => {
	await page.goto('https://example.com/');
	await paste('#plain', TEXT);
	assert.equal(await page.inputValue('#plain'), TEXT);
	assert.equal(await asking(), 0);
});
