/*
 *
 *	Copyright (c) 2026 Capitol Hill Consulting (Proprietary) Limited.
 *	SPDX-License-Identifier: MIT
 *
 *	The piistrip web page: take the personal details out of a piece of text
 *	before it is sent to anyone, all in the visitor's browser.
 *
 *	  [data-pii-strip]  the panel (index.html). Two modes:
 *	    strip    paste text, review what was found, copy the text with
 *	             labels in place of the details, and keep the key
 *	    restore  paste text that came back with labels, and get it with
 *	             the details put back
 *
 *	The key stays in this tab's memory until the tab is closed, so a round
 *	trip (strip, send, paste the answer back, restore) needs no file. It can
 *	also be downloaded and loaded again later. It is never stored by the page.
 *
 *	Nothing is sent: the built page is one file whose Content-Security-Policy
 *	(vite.config.mjs) has `default-src 'none'` and `connect-src 'none'`, so
 *	the browser itself refuses any request this page's scripts try to make
 *	and any file it tries to load, from its own host too. sealStatus() checks
 *	that and says so on the page. The work is in ./engine/.
 *
 */

import 'bootstrap/dist/css/bootstrap.min.css';
import '@fontsource/lato/latin-400.css';
import '@fontsource/lato/latin-700.css';
import './style.css';
import { sample, SAMPLES } from './samples.mjs';
import { find, LABELS, loadNames, manualEntity, matchesIn, parseKey, restoreText, strip } from './engine/index.mjs';

/** @typedef {import('./engine/pseudonymise.mjs').Entity} Entity */
/** @typedef {import('./engine/pseudonymise.mjs').KeyFile} KeyFile */
/** @typedef {import('./engine/pseudonymise.mjs').Matcher} Matcher */
/** @typedef {import('./engine/detect.mjs').PiiType} PiiType */

/** Rows of the review list shown at once; the filter finds the rest. */
const LIST_LIMIT = 200;

/**
 * A new element with its attributes and children.
 *
 * @param {Document} doc
 * @param {string} tag
 * @param {Record<string, string>} [attrs]
 * @param {Array<Node|string>} [children]
 */
function el(doc, tag, attrs = {}, children = []) {
	const node = doc.createElement(tag);
	for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
	node.append(...children);
	return node;
}

/**
 * Whether this page can send or load anything. It tries two things with
 * blobs it made itself: to fetch one, and to show one as a picture. If
 * the browser refuses both, the sealed policy is in force. Nothing leaves
 * the browser either way: the blobs are made here.
 *
 * @returns {Promise<boolean>}
 */
export async function sealStatus() {
	const fetched = await tryBlob('sealed?', 'text/plain', (url) => fetch(url));
	const shown = await tryBlob('<svg xmlns="http://www.w3.org/2000/svg"/>', 'image/svg+xml', (url) => new Promise((resolve, reject) => {
		const picture = new Image();
		picture.onload = resolve;
		picture.onerror = reject;
		picture.src = url;
	}));
	return !fetched && !shown;
}

/**
 * Whether the browser let the page use a blob it made.
 *
 * @param {string} content
 * @param {string} type
 * @param {(url: string) => Promise<unknown>} use
 */
async function tryBlob(content, type, use) {
	const url = URL.createObjectURL(new Blob([content], {type}));
	try {
		await use(url);
		return true;
	} catch {
		return false;
	} finally {
		URL.revokeObjectURL(url);
	}
}

/**
 * "4 × Name, 2 × Phone number": how many details of each kind.
 *
 * @param {Entity[]} entities accepted ones
 */
export function summary(entities) {
	/** @type {Map<PiiType, number>} */
	const byType = new Map();
	for (const e of entities) byType.set(e.type, (byType.get(e.type) ?? 0) + 1);
	return [...byType].sort((a, b) => b[1] - a[1]).map(([type, n]) => `${n} × ${LABELS[type]}`).join(', ');
}

/**
 * The text as it will be sent: labels in place of the details, each label
 * marked.
 *
 * @param {Document} doc
 * @param {string} text
 * @param {Matcher[]} matchers
 */
export function previewNodes(doc, text, matchers) {
	/** @type {Array<Node|string>} */
	const nodes = [];
	let at = 0;
	for (const m of matchesIn(text, matchers)) {
		if (m.start > at) nodes.push(text.slice(at, m.start));
		nodes.push(el(doc, 'mark', {class: 'ps-label'}, [m.label]));
		at = m.end;
	}
	if (at < text.length) nodes.push(text.slice(at));
	return nodes;
}

/**
 * What the page holds between steps. `key` is the newest key made in this
 * tab; `render` draws the review again after any change; `onKey` tells the
 * restore pane the key changed.
 *
 * @typedef {{
 *   doc: Document,
 *   text: string,
 *   entities: Entity[],
 *   priorKey: KeyFile|null,
 *   key: KeyFile|null,
 *   filter: string,
 *   url: string,
 *   render: () => void,
 *   onKey: () => void,
 * }} State
 */

/**
 * A button that copies `text` and says so.
 *
 * @param {Document} doc
 * @param {string} words
 * @param {() => string} text
 */
function copyButton(doc, words, text) {
	const button = el(doc, 'button', {type: 'button', class: 'btn btn-primary'}, [words]);
	button.addEventListener('click', async () => {
		try {
			await navigator.clipboard.writeText(text());
			button.textContent = 'Copied';
		} catch {
			button.textContent = 'Could not copy: select the text and copy it yourself';
		}
		setTimeout(() => { button.textContent = words; }, 2500);
	});
	return button;
}

/**
 * Show lines in an alert, or hide it.
 *
 * @param {HTMLElement} box
 * @param {string[]} lines
 */
function showErrors(box, lines) {
	box.replaceChildren(...lines.map((l) => el(box.ownerDocument, 'div', {}, [l])));
	box.classList.toggle('d-none', lines.length === 0);
}

/**
 * Read a key file the person picked.
 *
 * @param {HTMLInputElement} input
 * @returns {Promise<KeyFile|null>} null when no file is picked
 */
async function readKey(input) {
	const file = input.files?.[0];
	return file ? parseKey(await file.text()) : null;
}

/**
 * @param {HTMLElement} panel
 */
function initPanel(panel) {
	const doc = panel.ownerDocument;
	/** @param {string} sel */
	const q = (sel) => /** @type {HTMLElement} */ (panel.querySelector(sel));

	const seal = q('[data-ps-seal]');
	sealStatus().then((sealed) => {
		if (!sealed) {
			[...panel.children].forEach((child) => { if (child !== seal) child.classList.add('d-none'); });
			seal.classList.add('is-open');
			seal.textContent = 'This copy of the page is not sealed, so it will not run: your browser has to be able to block it from sending anything. If you are running it yourself, use the built page (npm run build, then npm run preview): the development server is not sealed.';
			return;
		}
		seal.classList.add('is-sealed');
		seal.textContent = 'Sealed: your browser is blocking this page from sending anything to anyone. Your text stays on this computer.';
	});

	const stripPane = q('[data-ps-strip]');
	const restorePane = q('[data-ps-restore]');
	panel.querySelectorAll('input[name="ps-mode"]').forEach((node) => {
		const radio = /** @type {HTMLInputElement} */ (node);
		radio.addEventListener('change', () => {
			if (!radio.checked) return;
			const restore = radio.value === 'restore';
			stripPane.classList.toggle('d-none', restore);
			restorePane.classList.toggle('d-none', !restore);
		});
	});

	/** @type {State} */
	const state = {doc, text: '', entities: [], priorKey: null, key: null, filter: '', url: '', render: () => { /* set by initStrip */ }, onKey: () => { /* set by initRestore */ }};
	initStrip(stripPane, state);
	initRestore(restorePane, state);
}

/**
 * The strip mode: paste, review, copy.
 *
 * @param {HTMLElement} pane
 * @param {State} state
 */
function initStrip(pane, state) {
	/** @param {string} sel */
	const q = (sel) => /** @type {HTMLElement} */ (pane.querySelector(sel));
	const input = /** @type {HTMLTextAreaElement} */ (q('[data-ps-text]'));
	const keyInput = /** @type {HTMLInputElement} */ (q('[data-ps-key-in]'));
	const companies = /** @type {HTMLInputElement} */ (q('[data-ps-companies]'));
	const errors = q('[data-ps-error]');
	const review = q('[data-ps-review]');
	state.render = () => renderReview(state, review);

	keyInput.addEventListener('change', async () => {
		state.priorKey = null;
		try {
			state.priorKey = await readKey(keyInput);
			showErrors(errors, []);
		} catch (e) {
			keyInput.value = '';
			showErrors(errors, [e instanceof Error ? e.message : String(e)]);
		}
		if (state.text) state.render();
	});

	// A button per made-up example: it fills the box and finds the details, so a visitor sees the whole thing in one click.
	const buttons = q('[data-ps-samples] .ps-samples-buttons');
	for (const [region, {label}] of Object.entries(SAMPLES)) {
		const button = el(pane.ownerDocument, 'button', {type: 'button', class: 'btn btn-sm btn-outline-secondary', 'data-ps-sample': region}, [label]);
		button.addEventListener('click', () => {
			input.value = sample(/** @type {keyof typeof SAMPLES} */ (region));
			q('[data-ps-find]').click();
		});
		buttons.append(button);
	}

	q('[data-ps-find]').addEventListener('click', async () => {
		review.classList.add('d-none');
		if (!input.value.trim()) {
			showErrors(errors, ['Paste or type some text first.']);
			return;
		}
		try {
			state.text = input.value;
			state.entities = await find(state.text, {companies: companies.checked});
			state.filter = '';
			showErrors(errors, []);
			state.render();
		} catch (e) {
			showErrors(errors, [e instanceof Error ? e.message : String(e)]);
		}
	});
}

/**
 * Steps 2 and 3: what was found, what was missed, and the stripped text.
 * Drawn again on every change.
 *
 * @param {State} state
 * @param {HTMLElement} review
 */
function renderReview(state, review) {
	const done = strip(state.text, state.entities, state.priorKey);
	state.key = done.key;
	state.onKey();
	review.replaceChildren(reviewIntro(state), listCard(state, done), addCard(state), resultCard(state, done));
	review.classList.remove('d-none');
}

/**
 * The heading and how much was found.
 *
 * @param {State} state
 */
function reviewIntro({doc, entities, priorKey}) {
	const accepted = entities.filter((e) => e.accepted);
	const intro = el(doc, 'div', {class: 'mb-3'}, [
		el(doc, 'h2', {class: 'h5'}, ['2. Check what was found']),
		el(doc, 'p', {class: 'mb-1'}, [
			entities.length
				? `${entities.length} details found${accepted.length ? ': ' + summary(accepted) : ''}.`
				: 'No personal details were found. Add any that were missed below.',
		]),
		el(doc, 'p', {class: 'small text-muted mb-0'}, ['Untick anything that is not personal. Add anything that was missed. Names and addresses are found from the words around them, so read the stripped text before you send it.']),
	]);
	if (priorKey) intro.append(el(doc, 'p', {class: 'small mb-0 mt-1'}, [`Carrying on from your key: ${priorKey.entries.length} details keep their labels.`]));
	return intro;
}

/**
 * Whether a detail matches the filter box.
 *
 * @param {Entity} e
 * @param {string} filter
 */
const matchesFilter = (e, filter) => {
	const f = filter.toLowerCase();
	return !f || e.values.some((v) => v.toLowerCase().includes(f)) || LABELS[e.type].toLowerCase().includes(f);
};

/** @typedef {ReturnType<typeof strip>} Done */

/**
 * One row of the review list: tick, label, kind, how it was written, times.
 *
 * @param {State} state
 * @param {Done} done
 * @param {Entity} e
 */
function entityRow(state, done, e) {
	const {doc} = state;
	const box = /** @type {HTMLInputElement} */ (el(doc, 'input', {type: 'checkbox', class: 'form-check-input', 'aria-label': 'Replace ' + e.values[0]}));
	box.checked = e.accepted;
	box.addEventListener('change', () => { e.accepted = box.checked; state.render(); });
	const label = done.labels.get(e.id) ?? '';
	return el(doc, 'tr', {class: e.accepted ? '' : 'text-muted'}, [
		el(doc, 'td', {}, [box]),
		el(doc, 'td', {class: 'text-nowrap'}, [e.accepted ? el(doc, 'mark', {class: 'ps-label'}, [label]) : 'kept']),
		el(doc, 'td', {}, [LABELS[e.type]]),
		el(doc, 'td', {class: 'ps-value'}, [e.values.join(' · ')]),
		el(doc, 'td', {class: 'text-end'}, [String(done.counts.get(label) ?? e.count)]),
	]);
}

/**
 * The details found, to tick or untick, with a filter.
 *
 * @param {State} state
 * @param {Done} done
 */
function listCard(state, done) {
	const {doc} = state;
	const search = /** @type {HTMLInputElement} */ (el(doc, 'input', {type: 'search', class: 'form-control form-control-sm ps-filter', placeholder: 'Filter…', 'aria-label': 'Filter the details'}));
	search.value = state.filter;
	search.addEventListener('change', () => { state.filter = search.value; state.render(); });
	const shown = state.entities.filter((e) => matchesFilter(e, state.filter));

	/** @param {string} words @param {boolean} on */
	const bulk = (words, on) => {
		const button = el(doc, 'button', {type: 'button', class: 'btn btn-sm btn-outline-secondary'}, [words]);
		button.addEventListener('click', () => { shown.forEach((e) => { e.accepted = on; }); state.render(); });
		return button;
	};
	const head = ['Becomes', 'Kind', 'Found as'].map((h) => el(doc, 'th', {scope: 'col'}, [h]));
	const table = el(doc, 'table', {class: 'table table-sm align-middle mb-0'}, [
		el(doc, 'thead', {}, [el(doc, 'tr', {}, [
			el(doc, 'th', {scope: 'col'}, [el(doc, 'span', {class: 'visually-hidden'}, ['Replace'])]),
			...head,
			el(doc, 'th', {scope: 'col', class: 'text-end'}, ['Times']),
		])]),
		el(doc, 'tbody', {}, shown.slice(0, LIST_LIMIT).map((e) => entityRow(state, done, e))),
	]);
	const more = shown.length > LIST_LIMIT ? [el(doc, 'p', {class: 'small text-muted mt-2 mb-0'}, [`Showing ${LIST_LIMIT} of ${shown.length}. Filter to find the rest.`])] : [];
	return el(doc, 'div', {class: 'card mb-3'}, [el(doc, 'div', {class: 'card-body'}, [
		el(doc, 'div', {class: 'd-flex flex-wrap gap-2 mb-2'}, [search, bulk('Tick all shown', true), bulk('Untick all shown', false)]),
		el(doc, 'div', {class: 'table-responsive ps-list'}, [table]),
		...more,
	])]);
}

/**
 * "Something was missed": type a detail and its kind; every place it
 * appears is replaced.
 *
 * @param {State} state
 */
function addCard(state) {
	const {doc} = state;
	const text = /** @type {HTMLInputElement} */ (el(doc, 'input', {type: 'text', class: 'form-control', placeholder: 'Exactly as it is written, e.g. Jennifer Martinez', 'aria-label': 'The detail that was missed'}));
	const kind = /** @type {HTMLSelectElement} */ (el(doc, 'select', {class: 'form-select', 'aria-label': 'What kind of detail'}, Object.entries(LABELS).map(([type, words]) => el(doc, 'option', {value: type}, [words]))));
	const form = el(doc, 'form', {class: 'row g-2 align-items-center'}, [
		el(doc, 'div', {class: 'col-md-6'}, [text]),
		el(doc, 'div', {class: 'col-md-4'}, [kind]),
		el(doc, 'div', {class: 'col-md-2 d-grid'}, [el(doc, 'button', {type: 'submit', class: 'btn btn-outline-primary'}, ['Add'])]),
	]);
	form.addEventListener('submit', (event) => {
		event.preventDefault();
		const entity = manualEntity(/** @type {PiiType} */ (kind.value), text.value);
		if (!entity) return;
		const existing = state.entities.find((e) => e.id === entity.id);
		if (!existing) state.entities.push(entity);
		else {
			const value = entity.values[0] ?? '';
			existing.accepted = true;
			if (!existing.values.includes(value)) existing.values.push(value);
		}
		state.render();
	});
	return el(doc, 'div', {class: 'card mb-3'}, [el(doc, 'div', {class: 'card-body'}, [
		el(doc, 'h3', {class: 'h6'}, ['Something was missed']),
		el(doc, 'p', {class: 'small text-muted'}, ['Type it as it appears. Every place it appears is replaced.']),
		form,
	])]);
}

/**
 * Step 3: the stripped text, to read and copy, and the key.
 *
 * @param {State} state
 * @param {Done} done
 */
function resultCard(state, done) {
	const {doc} = state;
	if (state.url) URL.revokeObjectURL(state.url);
	state.url = URL.createObjectURL(new Blob([JSON.stringify(done.key, null, 1)], {type: 'application/json'}));
	const keyLink = el(doc, 'a', {class: 'btn btn-outline-primary', href: state.url, download: `piistrip key ${new Date().toISOString().slice(0, 10)}.json`}, ['Download the key – keep it, never send it']);
	return el(doc, 'div', {class: 'card'}, [el(doc, 'div', {class: 'card-body'}, [
		el(doc, 'h2', {class: 'h5'}, ['3. Copy the stripped text']),
		el(doc, 'p', {class: 'small text-muted'}, [`${done.labels.size} details replaced. Read it through before you send it.`]),
		el(doc, 'div', {class: 'ps-preview mb-3', 'data-ps-out': ''}, previewNodes(doc, state.text, done.matchers)),
		el(doc, 'div', {class: 'd-flex flex-wrap gap-2'}, [copyButton(doc, 'Copy the stripped text', () => done.text), keyLink]),
		el(doc, 'p', {class: 'small text-muted mt-2 mb-0'}, ['The key is the only way to turn the labels back into the details. This tab remembers it until you close it, so you can paste the answer under "Put the details back" straight away. Download it if you will need it later.']),
		el(doc, 'div', {class: 'alert alert-warning mt-3 mb-0'}, [
			el(doc, 'strong', {}, ['Read the stripped text before you send it. ']),
			'The tool finds most personal details, not all of them: a name it does not know, an address written an unusual way. You are responsible for what you send.',
		]),
	])]);
}

/**
 * The restore mode: text that came back + the key, and the text with the
 * details back in.
 *
 * @param {HTMLElement} pane
 * @param {State} state
 */
function initRestore(pane, state) {
	const {doc} = state;
	/** @param {string} sel */
	const q = (sel) => /** @type {HTMLElement} */ (pane.querySelector(sel));
	const input = /** @type {HTMLTextAreaElement} */ (q('[data-ps-restore-text]'));
	const keyInput = /** @type {HTMLInputElement} */ (q('[data-ps-restore-key]'));
	const keyNote = q('[data-ps-restore-key-note]');
	const errors = q('[data-ps-restore-error]');
	const result = q('[data-ps-restore-result]');

	state.onKey = () => {
		keyNote.textContent = state.key && state.key.entries.length
			? `This tab has the key from the text you just stripped (${state.key.entries.length} details). Choose a key file only to use a different one.`
			: 'Choose the key you downloaded when you stripped the text.';
	};
	state.onKey();

	q('[data-ps-restore-go]').addEventListener('click', async () => {
		result.replaceChildren();
		try {
			const key = await readKey(keyInput) ?? state.key;
			if (!input.value.trim() || !key) {
				showErrors(errors, ['Paste the text and choose the key first.']);
				return;
			}
			const done = restoreText(input.value, key);
			showErrors(errors, []);
			const notes = [el(doc, 'p', {class: 'mb-2'}, [`${done.restored} labels turned back into the details.`])];
			if (done.unknown.length) notes.push(el(doc, 'p', {class: 'small text-warning-emphasis'}, [`This key does not know ${done.unknown.slice(0, 5).join(', ')}${done.unknown.length > 5 ? '…' : ''}: those came from another key, and are left as they are.`]));
			result.replaceChildren(
				...notes,
				el(doc, 'div', {class: 'ps-preview mb-3', 'data-ps-restored': ''}, [done.text]),
				copyButton(doc, 'Copy the restored text', () => done.text),
			);
		} catch (e) {
			showErrors(errors, [e instanceof Error ? e.message : String(e)]);
		}
	});
}

export function initPiiStrip() {
	const panels = document.querySelectorAll('[data-pii-strip]');
	panels.forEach((panel) => initPanel(/** @type {HTMLElement} */ (panel)));
	// best-effort: start the name lists loading now; find() asks again and
	// reports a failure where the person can see it.
	if (panels.length) loadNames().catch(() => { /* reported by find() */ });
}

initPiiStrip();
