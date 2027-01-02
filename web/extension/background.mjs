/*
 *	Copyright (c) 2027 Capitol Hill Consulting (Proprietary) Limited.
 *	SPDX-License-Identifier: MIT
 *
 *	The only part that writes the key. content.mjs sends it a pasted text and
 *	the finds to replace; it answers with the stripped text, never the key.
 */

import { strip } from '../engine/index.mjs';
import { readKey, saveKey } from './session-key.mjs';

/** @typedef {import('../engine/index.mjs').Entity} Entity */
/** @typedef {{type: 'strip', text: string, entities: Entity[]}} StripRequest */

/** Pastes wait for each other: two tabs at once must not both hand out [Name 1]. */
let last = Promise.resolve('');

/** @param {StripRequest} request */
async function stripWithKey({text, entities}) {
	const done = strip(text, entities, await readKey());
	await saveKey(done.key);
	return done.text;
}

chrome.runtime.onMessage.addListener((request, sender, answer) => {
	if (sender.id !== chrome.runtime.id || request?.type !== 'strip') return false;
	last = last.catch(() => '').then(() => stripWithKey(request));
	last.then((text) => answer({text}), (error) => answer({error: String(error)}));
	// The answer comes later.
	return true;
});
