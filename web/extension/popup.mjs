/*
 *	Copyright (c) 2027 Capitol Hill Consulting (Proprietary) Limited.
 *	SPDX-License-Identifier: MIT
 *
 *	The window under the toolbar button: puts the details back in an answer.
 *
 *	The restored text is shown here and not in the chat, because the chat's
 *	own code can read everything in its page.
 */

import { restoreText } from '../engine/index.mjs';
import { forgetKey, readKey } from './session-key.mjs';

/** @template {HTMLElement} T @param {string} id */
const byId = (id) => /** @type {T} */ (document.getElementById(id));

const answer = /** @type {HTMLTextAreaElement} */ (byId('answer'));
const restore = /** @type {HTMLButtonElement} */ (byId('restore'));
const copy = /** @type {HTMLButtonElement} */ (byId('copy'));

async function showState() {
	const count = (await readKey())?.entries.length ?? 0;
	byId('state').textContent = count
		? `The key holds ${count} ${count === 1 ? 'detail' : 'details'}.`
		: 'No key yet. Paste text with personal details into ChatGPT, Claude, Gemini or Copilot, and choose "Paste with labels".';
	for (const id of ['restore', 'download', 'forget']) /** @type {HTMLButtonElement} */ (byId(id)).disabled = !count;
}

/** The text selected in the chat; empty on any other page, where we have no script to ask. */
async function selected() {
	try {
		const [tab] = await chrome.tabs.query({active: true, currentWindow: true});
		return tab?.id === undefined ? '' : String((await chrome.tabs.sendMessage(tab.id, {type: 'selection'}))?.text ?? '');
	} catch {
		return '';
	}
}

async function putBack() {
	const key = await readKey();
	if (!key) return;
	const done = restoreText(answer.value, key);
	byId('restored').textContent = done.text;
	byId('note').textContent = `${done.restored} ${done.restored === 1 ? 'label' : 'labels'} turned back.`
		+ (done.unknown.length ? ` Not in this key, left as they are: ${done.unknown.join(', ')}.` : '');
	byId('result').hidden = false;
}

restore.addEventListener('click', putBack);

copy.addEventListener('click', async () => {
	await navigator.clipboard.writeText(byId('restored').textContent ?? '');
	copy.textContent = 'Copied';
	setTimeout(() => { copy.textContent = 'Copy'; }, 2000);
});

byId('download').addEventListener('click', async () => {
	const link = document.createElement('a');
	link.href = URL.createObjectURL(new Blob([JSON.stringify(await readKey(), null, 1)], {type: 'application/json'}));
	link.download = `piistrip key ${new Date().toISOString().slice(0, 10)}.json`;
	link.click();
	URL.revokeObjectURL(link.href);
});

byId('forget').addEventListener('click', async () => {
	await forgetKey();
	byId('result').hidden = true;
	await showState();
});

await showState();
answer.value = await selected();
if (answer.value.trim() && !restore.disabled) await putBack();
