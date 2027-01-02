/*
 *
 *	Copyright (c) 2026 Capitol Hill Consulting (Proprietary) Limited.
 *	SPDX-License-Identifier: MIT
 *
 *	piistrip: take the personal details out of a piece of text, and put them
 *	back later from a key.
 *
 *	  stripText()     text in; text with labels like [Name 1], and the key, out
 *	  restoreText()   text with labels + the key in; the original details out
 *
 *	For a review step between finding and replacing (untick a find, add one
 *	that was missed), use find() and strip():
 *
 *	  find()          the details found in the text, each one accepted
 *	  strip()         the text with the accepted details replaced
 *
 *	To strip several texts with one key, or the cells of a table, use the
 *	parts those four are made of (the website for files at automize.co.za
 *	does):
 *
 *	  detect()         the finds in one text; with a hint ("name"), the whole
 *	                   text is one find of that kind
 *	  headerType()     what a column header says its cells hold, or null
 *	  entitiesFrom()   finds, grouped into details
 *	  assignLabels()   a label for each accepted detail, and the key
 *	  buildMatchers()  the patterns that find every way a detail is written
 *	  matchesIn()      where those are in a text
 *	  replaceAll()     a text with them replaced
 *	  countLabels()    how often each label was written
 *	  restoreMatches() where a key's labels are in a text
 *	  useNameData() / hasNameData()  the name lists, when you load them yourself
 *
 *	Nothing here sends anything anywhere: there is no network code in this
 *	package, and it uses no other package.
 *
 */

import { detect, headerType, LABELS } from './detect.mjs';
import { hasNameData, useNameData } from './names.mjs';
import { assignLabels, buildMatchers, countLabels, entitiesFrom, manualEntity, matchesIn, parseKey, replaceAll, restoreMatches } from './pseudonymise.mjs';

/** @typedef {import('./pseudonymise.mjs').KeyFile} KeyFile */
/** @typedef {import('./pseudonymise.mjs').Entity} Entity */
/** @typedef {import('./pseudonymise.mjs').Matcher} Matcher */
/** @typedef {import('./base.mjs').Finding} Finding */
/** @typedef {import('./base.mjs').PiiType} PiiType */
/**
 * What to look for beyond the usual.
 *
 * @typedef {object} Options
 * @property {boolean} [dates] take out every date, not only a date of birth
 * @property {boolean} [urls] take out every web address
 * @property {boolean} [companies] take out company names that end in a legal form ("Acme Holdings (Pty) Ltd", "Beta Inc.")
 * @property {string[]} [always] your own words to take out wherever they appear (a client, a project)
 * @property {string[]} [never] words to leave alone even when they look like a detail
 */

/**
 * Load the name lists (about 150 KB compressed; the Python version reads the same file) if they are not in yet.
 * Names cannot be looked for before this.
 */
export async function loadNames() {
	if (hasNameData()) return;
	useNameData((await import('./names.json', {with: {type: 'json'}})).default);
}

/**
 * The personal details found in `text`, in the order first found. Each one
 * starts accepted; set `accepted = false` on any that should stay as it is.
 *
 * @param {string} text
 * @param {Options} [options]
 * @returns {Promise<Entity[]>}
 */
export async function find(text, options = {}) {
	await loadNames();
	const never = new Set((options.never ?? []).map((term) => term.trim().toLowerCase()).filter(Boolean));
	const entities = entitiesFrom(detect(text, null, options)).filter((e) => !e.values.some((v) => never.has(v.toLowerCase())));
	for (const term of options.always ?? []) {
		const [written] = spellings(text, term.trim());
		const listed = written === undefined ? null : manualEntity('custom', written);
		if (listed && !entities.some((e) => e.id === listed.id || e.values.some((v) => v.toLowerCase() === listed.key))) entities.push(listed);
	}
	return entities;
}

/**
 * The ways `term` is written in `text`, whatever its case, in the order
 * first met: the key keeps the text's own spelling, so it comes back as it was.
 *
 * @param {string} text
 * @param {string} term
 * @returns {string[]}
 */
function spellings(text, term) {
	const lower = text.toLowerCase();
	const want = term.toLowerCase();
	if (!want) return [];
	// A letter whose lower case is longer would shift every place after it: keep the term as given then.
	if (lower.length !== text.length) return lower.includes(want) ? [term] : [];
	const found = new Set();
	for (let at = lower.indexOf(want); at >= 0; at = lower.indexOf(want, at + want.length)) found.add(text.slice(at, at + want.length));
	return [...found];
}

/**
 * `text` with every accepted detail replaced by its label, the key that
 * turns the labels back, and how often each label was written.
 *
 * @param {string} text
 * @param {Entity[]} entities from find(), with any changes made in review
 * @param {KeyFile|null} [key] a key from earlier, so the same detail keeps its label
 * @returns {{text: string, key: KeyFile, labels: Map<string, string>, counts: Map<string, number>, matchers: Matcher[]}}
 */
export function strip(text, entities, key = null) {
	const {labels, key: newKey} = assignLabels(entities, key, text);
	const matchers = buildMatchers(entities, labels);
	return {text: replaceAll(text, matchers), key: newKey, labels, counts: countLabels([text], matchers), matchers};
}

/**
 * find() and strip() in one step, with every find accepted.
 *
 * It finds most details, not all of them. Read the result before sending it.
 *
 * @param {string} text
 * @param {KeyFile|null} [key] a key from earlier, so the same detail keeps its label
 * @param {Options} [options]
 * @returns {Promise<{text: string, key: KeyFile, entities: Entity[]}>}
 */
export async function stripText(text, key = null, options = {}) {
	const entities = await find(text, options);
	const done = strip(text, entities, key);
	return {text: done.text, key: done.key, entities};
}

/**
 * `text` with every label the key knows turned back into its detail.
 *
 * @param {string} text
 * @param {KeyFile} key
 * @returns {{text: string, restored: number, unknown: string[]}} `unknown` are labels this key does not hold
 */
export function restoreText(text, key) {
	const {matches, unknown} = restoreMatches(text, key);
	let out = '';
	let at = 0;
	for (const m of matches) {
		out += text.slice(at, m.start) + m.label;
		at = m.end;
	}
	return {text: out + text.slice(at), restored: matches.length, unknown};
}

export {
	assignLabels, buildMatchers, countLabels, detect, entitiesFrom, hasNameData, headerType, LABELS,
	manualEntity, matchesIn, parseKey, replaceAll, restoreMatches, useNameData,
};
