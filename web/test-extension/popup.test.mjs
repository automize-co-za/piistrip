/*
 *	Copyright (c) 2027 Capitol Hill Consulting (Proprietary) Limited.
 *	SPDX-License-Identifier: MIT
 *
 *	The popup: putting the details back.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { context, id, page, paste, press, TEXT } from './browser.mjs';

test('the popup puts the details back, and can forget the key', async () => {
	await paste('#plain', TEXT);
	await press(0);
	const popup = await context.newPage();
	await popup.goto(`chrome-extension://${id}/popup.html`);
	assert.equal(await popup.textContent('#state'), 'The key holds 2 details.');
	await popup.fill('#answer', 'Thank you, [Name 1] and [Name 7].');
	await popup.click('#restore');
	assert.equal(await popup.textContent('#restored'), 'Thank you, Jennifer Martinez and [Name 7].');
	assert.match(await popup.textContent('#note') ?? '', /1 label turned back.*\[Name 7\]/);
	await popup.click('#forget');
	assert.match(await popup.textContent('#state') ?? '', /^No key yet/);
	assert.ok(await popup.isDisabled('#restore'));
	await popup.close();
});

test('the popup picks up the answer selected in the chat', async () => {
	await paste('#plain', TEXT);
	await press(0);
	// The test browser cannot open the real popup, so its page sits in a tab behind the chat: "the tab in front" is the chat, as it is for the real one.
	const popup = await context.newPage();
	await popup.goto(`chrome-extension://${id}/popup.html`);
	await page.bringToFront();
	await page.locator('#reply').selectText();
	await popup.reload();
	await popup.waitForSelector('#result:not([hidden])', {state: 'attached'});
	assert.equal(await popup.textContent('#restored'), 'Thank you, Jennifer Martinez.');
	await popup.close();
});
