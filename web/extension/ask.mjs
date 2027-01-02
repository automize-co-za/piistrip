/*
 *	Copyright (c) 2027 Capitol Hill Consulting (Proprietary) Limited.
 *	SPDX-License-Identifier: MIT
 *
 *	The question shown over the chat when a paste holds personal details.
 */

/** @typedef {import('../engine/detect.mjs').PiiType} PiiType */
/** @typedef {{type: PiiType, count: number, label: string}} Kind */
/**
 * @typedef {object} Choices
 * @property {(chosen: Set<PiiType>) => Promise<boolean>} strip replace these kinds and paste
 * @property {() => boolean} asItIs paste the text unchanged
 * @property {() => void} cancel paste nothing
 */

const STYLE = `
	:host { all: initial; }
	.box { position: fixed; right: 20px; bottom: 20px; z-index: 2147483647; box-sizing: border-box; width: min(360px, calc(100vw - 40px)); padding: 16px; border: 1px solid #d9d9d9; border-left: 4px solid #e39336; border-radius: 8px; background: #fff; color: #262626; box-shadow: 0 8px 28px rgba(24, 28, 50, .25); font: 14px/1.5 system-ui, sans-serif; }
	h2 { margin: 0 0 4px; font-size: 16px; color: #2a2f5b; }
	p { margin: 0 0 8px; }
	label { display: flex; gap: 8px; align-items: center; padding: 2px 0; }
	.kinds { max-height: 180px; margin-bottom: 8px; overflow-y: auto; }
	.buttons { display: flex; flex-wrap: wrap; gap: 8px; }
	button { padding: 7px 12px; border: 1px solid #d9d9d9; border-radius: 6px; background: #fff; color: #262626; font: inherit; cursor: pointer; }
	button.main { border-color: #0b5ed7; background: #0b5ed7; color: #fff; font-weight: 600; }
	button:disabled { opacity: .6; cursor: default; }
	:focus-visible { outline: 2px solid #0b5ed7; outline-offset: 2px; }
	.small { margin: 10px 0 0; font-size: 12px; color: #5b6472; }
	.wrong { color: #b02a37; }
`;

/**
 * @param {Document} doc
 * @param {string} tag
 * @param {string} [words]
 * @param {string} [className]
 */
function el(doc, tag, words = '', className = '') {
	const node = doc.createElement(tag);
	node.textContent = words;
	if (className) node.className = className;
	return node;
}

/**
 * Ask what to do with the paste.
 *
 * @param {Document} doc
 * @param {Kind[]} kinds
 * @param {Choices} choices
 * @returns {() => void} takes the question away
 */
export function askBox(doc, kinds, choices) {
	const host = doc.createElement('piistrip-question');
	// Closed: the chat's own code cannot look inside.
	const root = host.attachShadow({mode: 'closed'});
	// A sheet made in code: the chat's own rules may forbid a <style> element.
	const sheet = new CSSStyleSheet();
	sheet.replaceSync(STYLE);
	root.adoptedStyleSheets = [sheet];

	const total = kinds.reduce((n, kind) => n + kind.count, 0);
	const box = el(doc, 'div', '', 'box');
	box.setAttribute('role', 'dialog');
	box.setAttribute('aria-labelledby', 'title');
	const title = el(doc, 'h2', total === 1 ? '1 personal detail in this text' : `${total} personal details in this text`);
	title.id = 'title';

	const list = el(doc, 'div', '', 'kinds');
	const boxes = kinds.map(({type, count, label}) => {
		const row = el(doc, 'label');
		const tick = doc.createElement('input');
		tick.type = 'checkbox';
		tick.checked = true;
		row.append(tick, `${count} × ${label}`);
		list.append(row);
		return {type, tick};
	});

	const wrong = el(doc, 'p', '', 'wrong');
	wrong.setAttribute('role', 'alert');
	wrong.hidden = true;
	const strip = /** @type {HTMLButtonElement} */ (el(doc, 'button', 'Paste with labels', 'main'));
	const asItIs = el(doc, 'button', 'Paste as it is');
	const cancel = el(doc, 'button', 'Cancel');
	const buttons = el(doc, 'div', '', 'buttons');
	buttons.append(strip, asItIs, cancel);
	box.append(title, el(doc, 'p', 'Replace them with labels such as [Name 1]?'), list, wrong, buttons,
		el(doc, 'p', 'It can miss some. Read the text before you send it. To put the details back, select the answer and click the piistrip button.', 'small'));
	root.append(box);

	const close = () => host.remove();
	/** @param {string} words */
	const fail = (words) => {
		wrong.textContent = words;
		wrong.hidden = false;
		strip.disabled = false;
	};
	strip.addEventListener('click', async () => {
		strip.disabled = true;
		try {
			if (await choices.strip(new Set(boxes.filter(({tick}) => tick.checked).map(({type}) => type)))) close();
			else fail('This text box did not take the text. Use piistrip.com instead.');
		} catch {
			// After an update of the extension, the script in an open page has lost its other half.
			fail('piistrip could not do this. Nothing was pasted. Reload the page and try again.');
		}
	});
	asItIs.addEventListener('click', () => {
		if (choices.asItIs()) close();
		else fail('This text box did not take the text.');
	});
	cancel.addEventListener('click', () => { close(); choices.cancel(); });
	box.addEventListener('keydown', (event) => {
		// Keys pressed here are not for the chat.
		event.stopPropagation();
		if (event.key === 'Escape') cancel.click();
	});

	doc.documentElement.append(host);
	strip.focus();
	return close;
}
