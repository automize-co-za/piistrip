/*
 *	Copyright (c) 2027 Capitol Hill Consulting (Proprietary) Limited.
 *	SPDX-License-Identifier: MIT
 *
 *	Runs in the AI chat's page. When text with personal details is pasted, it
 *	holds the paste back and asks: labels, or as it is?
 *
 *	The chat's own code must not see the details before the person decides:
 *	  - it starts before the page does (run_at document_start), so its paste
 *	    listener on `window` is the first to hear a paste, and stops it there;
 *	  - the question is drawn in a closed shadow root, and says only how many
 *	    of each kind were found, never the details.
 *
 *	A paste with nothing personal in it is not touched at all.
 */

import { detect, LABELS } from '../engine/detect.mjs';
import { useNameData } from '../engine/names.mjs';
import NAMES from '../engine/names.json' with { type: 'json' };
import { entitiesFrom } from '../engine/pseudonymise.mjs';
import { askBox } from './ask.mjs';
import { editorOf, insertText, keepPlace } from './insert.mjs';

/** @typedef {import('../engine/index.mjs').Entity} Entity */

useNameData(NAMES);

/** Takes the question away, when one is showing. @type {(() => void)|null} */
let dismiss = null;

/** True while we put text in ourselves: that paste is not to be held back. */
let ours = false;

/**
 * How many of each kind, most first.
 *
 * @param {Entity[]} entities
 */
export function kinds(entities) {
	/** @type {Map<import('../engine/detect.mjs').PiiType, number>} */
	const counts = new Map();
	for (const {type} of entities) counts.set(type, (counts.get(type) ?? 0) + 1);
	return [...counts].sort((a, b) => b[1] - a[1]).map(([type, count]) => ({type, count, label: LABELS[type]}));
}

/**
 * @param {string} text
 * @param {Entity[]} entities
 * @returns {Promise<string>}
 */
async function stripped(text, entities) {
	const answer = await chrome.runtime.sendMessage({type: 'strip', text, entities});
	if (typeof answer?.text !== 'string') throw new Error(answer?.error ?? 'No answer');
	return answer.text;
}

/** @param {ClipboardEvent} event */
function onPaste(event) {
	// A file or picture goes through: we read text only.
	if (ours || !event.isTrusted || !event.clipboardData || event.clipboardData.files.length) return;
	const text = event.clipboardData.getData('text/plain');
	const editor = editorOf(event);
	if (!editor || !text.trim()) return;
	const entities = entitiesFrom(detect(text));
	if (!entities.length) return;

	event.preventDefault();
	event.stopImmediatePropagation();
	dismiss?.();
	const putBack = keepPlace(editor);
	/** @param {string} words */
	const insert = (words) => {
		putBack();
		ours = true;
		try { return insertText(editor, words); } finally { ours = false; }
	};
	dismiss = askBox(document, kinds(entities), {
		strip: async (chosen) => {
			for (const entity of entities) entity.accepted = chosen.has(entity.type);
			return insert(await stripped(text, entities));
		},
		asItIs: () => insert(text),
		cancel: putBack,
	});
}

window.addEventListener('paste', onPaste, true);

// The popup asks what is selected, so an answer need not be copied by hand.
chrome.runtime.onMessage.addListener((request, sender, answer) => {
	if (sender.id === chrome.runtime.id && request?.type === 'selection') answer({text: String(window.getSelection() ?? '')});
	return false;
});
