/*
 *
 *	Copyright (c) 2026 Capitol Hill Consulting (Proprietary) Limited.
 *	SPDX-License-Identifier: MIT
 *
 *	What every finder shares: the rules of rules.json, turned into patterns
 *	that can run, and the two ways of reading a pattern's matches.
 *
 *	Kept line for line with src/piistrip/_base.py.
 *
 */


import RULES from './rules.json' with { type: 'json' };

export { RULES };

/** @typedef {'name'|'address'|'postcode'|'email'|'phone'|'uk_ni'|'nhs'|'sa_id'|'id'|'iban'|'card'|'bank_account'|'sort_code'|'dob'|'passport'|'tax_ref'|'ip'|'us_ssn'|'national_id'|'licence'|'vat'|'routing'|'gps'|'mac'|'secret'|'vehicle'|'date'|'url'|'wallet'|'company_reg'|'company'|'custom'} PiiType */
/**
 * One find. `cell`: the whole of a spreadsheet or CSV cell, taken because
 * of its column's header.
 *
 * `weak`: a bare number that only passed a check; a find with a label wins
 * over it.
 *
 * @typedef {{start: number, end: number, type: PiiType, value: string, cell?: boolean, weak?: boolean}} Finding
 */
/** Where a match is, and its text: [start, end, text]. @typedef {[number, number, string]} Span */

/** The word each kind of detail is replaced with: [Name 1], [UK NI number 1]. */
export const LABELS = /** @type {Record<PiiType, string>} */ (RULES.labels);

/** Which find wins when two overlap: lower first. A column header beats everything. */
export const PRIORITY = /** @type {Record<PiiType, number>} */ (Object.fromEntries(RULES.priority.map((type, i) => [type, i + 1])));

/** @type {Record<string, string[]>} */
const WORDS = RULES.words;
/** @type {Record<string, string>} */
const FRAGMENTS = RULES.fragments;
/** @type {Record<string, string>} */
const PATTERNS = RULES.patterns;

/** Capitalised words that are not names, so "Dear Sir" and "Invoice Total" stay as they are. Lower case. */
export const NOT_NAMES = new Set(WORDS.not_names);
/** How a letter is closed. The line after one is looked at for a name; an address ends before one. */
export const SIGN_OFFS = WORDS.signoffs ?? [];
/** Countries, states and cities that are also first names. Lower case. */
export const PLACES = new Set(WORDS.places);

/**
 * A label in either case: `ci('Name')` matches "name", "Name" and "NAME".
 *
 * @param {string} words
 */
function ci(words) {
	return words.replace(/[a-z]/gi, (c) => `[${c.toLowerCase()}${c.toUpperCase()}]`).replace(/ /g, '\\s+');
}

/** @param {string[]} labels */
export const labelGroup = (labels) => `(?:${labels.map(ci).join('|')})`;

// {WORD}, {labels:name_labels}, {words:titles}, {phrases:greetings}; not the {L} of \p{L}.
const PLACEHOLDER = /(?<!\\p)\{([A-Z_]+|(?:labels|words|phrases):[a-z_]+)\}/g;

/**
 * What a placeholder stands for.
 *
 * @param {string} name "WORD", or "labels:name_labels"
 */
function piece(name) {
	const [kind, list] = name.split(':');
	if (list === undefined) {
		const fragment = FRAGMENTS[name];
		if (fragment === undefined) throw new Error(`rules.json has no fragment ${name}`);
		return fragment;
	}
	const words = WORDS[list];
	if (words === undefined) throw new Error(`rules.json has no word list ${list}`);
	if (kind === 'labels') return labelGroup(words);
	return kind === 'phrases' ? words.join('|').replaceAll(' ', '[ \\t]+') : words.join('|');
}

/**
 * A pattern of rules.json with every placeholder filled in, pieces inside
 * pieces too.
 *
 * @param {string} pattern
 */
export function fill(pattern) {
	let out = pattern;
	for (let next = out.replace(PLACEHOLDER, (_, name) => piece(name)); next !== out; next = out.replace(PLACEHOLDER, (_, name) => piece(name))) out = next;
	return out;
}

/** @type {Map<string, RegExp>} */
const compiled = new Map();

/**
 * A named pattern of rules.json, ready to run.
 *
 * @param {string} name
 * @param {string} flags "gu" to find every match, "u" to test one piece of text
 */
function named(name, flags) {
	const key = `${flags}:${name}`;
	let re = compiled.get(key);
	if (!re) {
		const source = PATTERNS[name];
		if (source === undefined) throw new Error(`rules.json has no pattern ${name}`);
		re = new RegExp(fill(source), flags);
		compiled.set(key, re);
	}
	return re;
}

/** A named pattern, to find every match with spans() or tailSpans(). @param {string} name */
export const pattern = (name) => named(name, 'gu');
/** A named pattern, to test one piece of text or take its first match. @param {string} name */
export const tester = (name) => named(name, 'u');

/**
 * `s` with every character that means something in a pattern escaped, so it is matched as written.
 *
 * @param {string} s
 */
export const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Every match of `re` in `text`, as [start, end, matched text].
 *
 * @param {string} text
 * @param {RegExp} re must have the g flag
 * @returns {Span[]}
 */
export function spans(text, re) {
	/** @type {Span[]} */
	const out = [];
	for (const m of text.matchAll(re)) {
		if (m.index === undefined || m[0] === '') continue;
		out.push([m.index, m.index + m[0].length, m[0]]);
	}
	return out;
}

/**
 * Like spans(), for a pattern whose LAST group is the detail: its offset is
 * the end of the match minus its length, which holds as long as nothing
 * follows the group in the pattern.
 *
 * @param {string} text
 * @param {RegExp} re must have the g flag; the detail is its last group, at the end
 * @returns {Span[]}
 */
export function tailSpans(text, re) {
	/** @type {Span[]} */
	const out = [];
	for (const m of text.matchAll(re)) {
		const found = m[m.length - 1];
		if (!found || m.index === undefined) continue;
		const end = m.index + m[0].length;
		out.push([end - found.length, end, found]);
	}
	return out;
}
