/*
 *	Copyright (c) 2027 Capitol Hill Consulting (Proprietary) Limited.
 *	SPDX-License-Identifier: MIT
 *
 *	The built extension in a real browser (npm run extension first):
 *
 *		npm run test:extension
 *
 *	The two test files run side by side, each in its own browser.
 *
 *	The chat is a stand-in served at chatgpt.com's address; nothing goes to
 *	the real one. It writes down every paste its own code gets to see.
 */

import { after, before, beforeEach } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const EXTENSION = fileURLToPath(new URL('../dist-extension', import.meta.url));
export const TEXT = 'Dear Jennifer Martinez,\n\nYour SSN 536-22-8726 is on file.';
export const LABELLED = 'Dear [Name 1],\n\nYour SSN [US SSN 1] is on file.';

/** Three kinds of text box: plain, rich with no paste code, and rich with its own (as ProseMirror has). */
const CHAT = `<!doctype html><script>
	window.seen = [];
	window.addEventListener('paste', (e) => seen.push(e.clipboardData.getData('text/plain')), true);
</script>
<textarea id="plain"></textarea><input type="password" id="secret">
<div id="rich" contenteditable="true" style="white-space:pre-wrap;min-height:2em"></div>
<div id="own" contenteditable="true" style="white-space:pre-wrap;min-height:2em"></div>
<p id="reply">Thank you, [Name 1].</p>
<script>
	own.addEventListener('paste', (e) => { e.preventDefault(); own.textContent += 'own:' + e.clipboardData.getData('text/plain'); });
</script>`;

/** @type {import('playwright').BrowserContext} */
export let context;
/** @type {import('playwright').Page} */
export let page;
/** @type {string} */
export let id;
/** @type {string[]} */
export const requests = [];

before(async () => {
	context = await chromium.launchPersistentContext('', {
		channel: 'chromium',
		headless: true,
		args: [`--disable-extensions-except=${EXTENSION}`, `--load-extension=${EXTENSION}`],
	});
	// A step that hangs should say so soon.
	context.setDefaultTimeout(8000);
	await context.grantPermissions(['clipboard-read', 'clipboard-write']);
	context.on('request', (request) => { if (/^https?:/.test(request.url())) requests.push(request.url()); });
	await context.route(/^https?:/, (route) => route.fulfill({contentType: 'text/html', body: CHAT}));
	const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
	id = new URL(worker.url()).host;
});
after(() => context?.close());

beforeEach(async () => {
	await context.serviceWorkers()[0]?.evaluate(() => chrome.storage.session.clear());
	await page?.close();
	page = await context.newPage();
	await page.goto('https://chatgpt.com/');
	requests.length = 0;
});

/** @param {string} box @param {string} text */
export async function paste(box, text) {
	await page.evaluate((words) => navigator.clipboard.writeText(words), text);
	await page.locator(box).click();
	await page.keyboard.press('ControlOrMeta+V');
}
export const asking = () => page.locator('piistrip-question').count();
export const seen = () => page.evaluate('window.seen');
/** The question has the focus on "Paste with labels"; the others follow it. @param {number} tabs */
export async function press(tabs) {
	for (let i = 0; i < tabs; i++) await page.keyboard.press('Tab');
	await page.keyboard.press('Enter');
	await page.waitForFunction(() => !document.querySelector('piistrip-question'));
}
