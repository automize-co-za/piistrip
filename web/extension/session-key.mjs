/*
 *	Copyright (c) 2027 Capitol Hill Consulting (Proprietary) Limited.
 *	SPDX-License-Identifier: MIT
 *
 *	The key, while the browser is open.
 *
 *	It is kept in chrome.storage.session: in memory, never on disk, gone when
 *	the browser closes, and out of reach of web pages and of our own script
 *	inside them. One key serves every tab, so a person is [Name 1] in all.
 */

/** @typedef {import('../engine/index.mjs').KeyFile} KeyFile */

const SLOT = 'key';

/** @returns {Promise<KeyFile|null>} */
export async function readKey() {
	return /** @type {KeyFile|undefined} */ ((await chrome.storage.session.get(SLOT))[SLOT]) ?? null;
}

/** @param {KeyFile} key */
export const saveKey = (key) => chrome.storage.session.set({[SLOT]: key});

export const forgetKey = () => chrome.storage.session.remove(SLOT);
