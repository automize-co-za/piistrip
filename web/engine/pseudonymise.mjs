/*
 *
 *	Copyright (c) 2026 Capitol Hill Consulting (Proprietary) Limited.
 *	SPDX-License-Identifier: MIT
 *
 *	Turn personal details into labels, the same label every time:
 *	"John Smith" is [Name 1] wherever it appears, and next time too when the key from this time
 *	is loaded first.
 *
 *	  entitiesFrom()  groups the finds of detect.mjs into the details found
 *	                  (one per person, address, number…), for review.
 *	  assignLabels()  gives each accepted detail its label, keeping the ones
 *	                  a loaded key already has.
 *	  replaceAll()    writes the labels into a piece of text: every place the
 *	                  detail's text appears, not only where it was found, so a
 *	                  name found after "Dear" is also replaced in the body.
 *	  restore()       puts the details back from the key.
 *
 *	The key is never sent anywhere: the person keeps it. Without it a label cannot be turned back into the detail.
 *
 */

import { escapeRe, fill, LABELS } from './base.mjs';
import RULES from './rules.json' with { type: 'json' };

/** @typedef {import('./base.mjs').PiiType} PiiType */
/** @typedef {import('./base.mjs').Finding} Finding */

/**
 * One detail found: a person's name, an address, an ID number. `values` are
 * the ways it is written ("(312) 555-0180", "312-555-0180").
 *
 * @typedef {{id: string, type: PiiType, key: string, values: string[], count: number, accepted: boolean, manual: boolean, cell?: boolean, parent?: string}} Entity
 */

/** @typedef {{label: string, type: PiiType, key: string, values: string[], of?: string}} KeyEntry */
/** @typedef {{kind: 'automize-pseudonym-key', version: 1, created: string, entries: KeyEntry[]}} KeyFile */

const KEY_KIND = 'automize-pseudonym-key';

/** Types matched in any letter case. The rest are numbers and codes. */
const CASELESS = new Set(['name', 'address', 'email', 'postcode', 'uk_ni', 'iban', 'passport', ...RULES.caseless]);

/**
 * What makes two ways of writing a detail the same detail: case, spacing and
 * punctuation do not count; a phone number is its digits, with +44 / +27
 * read as the leading 0.
 *
 * @param {PiiType} type
 * @param {string} value
 */
export function keyOf(type, value) {
	const v = value.trim();
	const compare = KEY_OF[type];
	return compare ? compare(v) : v.toUpperCase().replace(/[\s-]/g, '');
}

/** @param {string} v lower case, with dots, commas and runs of spaces as one space */
const looseKey = (v) => v.toLowerCase().replace(/[.,]/g, ' ').replace(/\s+/g, ' ').trim();
const COMPANY_TAIL = new RegExp(fill(RULES.patterns.company_tail), 'u');
/** @param {string} v */
const oneSpace = (v) => v.replace(/\s+/g, ' ');
/** @param {string} v every character counts, and so does its case */
const asWritten = (v) => v;

/**
 * How each kind of detail is compared. A kind not here is compared in upper
 * case without spaces or dashes.
 *
 * @type {Partial<Record<PiiType, (v: string) => string>>}
 */
const KEY_OF = {
	// A phone number is its digits, with +44 / +27 read as the leading 0.
	phone: (v) => {
		let d = v.replace(/\D/g, '');
		if (d.startsWith('44') && d.length === 12) d = '0' + d.slice(2);
		if (d.startsWith('27') && d.length === 11) d = '0' + d.slice(2);
		return d;
	},
	// "Martinez, Jennifer" is "Jennifer Martinez".
	name: (v) => {
		const [last, first, ...rest] = v.split(',');
		return looseKey(first?.trim() && !rest.length ? first + ' ' + last : v);
	},
	address: looseKey,
	// "Acme Holdings (Pty) Ltd" is "Acme Holdings": the legal ending does not count.
	company: (v) => looseKey(v.replace(COMPANY_TAIL, '')),
	email: (v) => v.toLowerCase(),
	dob: oneSpace,
	date: oneSpace,
	gps: oneSpace,
	custom: (v) => oneSpace(v.toLowerCase()),
	secret: asWritten,
	url: asWritten,
};

/**
 * The details in a set of finds, most found first.
 *
 * @param {Finding[]} findings
 * @returns {Entity[]}
 */
export function entitiesFrom(findings) {
	/** @type {Map<string, Entity>} */
	const byKey = new Map();
	for (const f of findings) {
		const key = keyOf(f.type, f.value);
		if (!key) continue;
		const id = f.type + ':' + key;
		let e = byKey.get(id);
		if (!e) {
			e = {id, type: f.type, key, values: [], count: 0, accepted: true, manual: false};
			byKey.set(id, e);
		}
		if (!e.values.includes(f.value)) e.values.push(f.value);
		if (f.cell) e.cell = true;
		e.count++;
	}
	return foldNameParts([...byKey.values()]);
}

/**
 * Link a name part ("Dan", "Refilwe") to the one full name it belongs to,
 * so its label shows who it belongs to ("[Name 1a]") and restoring puts back
 * the part's own words.
 *
 * Not a whole cell under a name column ("Sarah" under "First name"), and
 * not a word two people share: each keeps the plain label it has today.
 *
 * @param {Entity[]} list
 * @returns {Entity[]}
 */
function foldNameParts(list) {
	const parts = nameParts(list);
	const byKey = new Map(list.filter((e) => e.type === 'name').map((e) => [e.key, e]));
	/** @type {Entity[]} */
	const added = [];
	for (const e of list) {
		if (e.type !== 'name' || !e.accepted) continue;
		for (const [word, spelling] of orderedNameParts(e)) {
			if (parts.get(word) !== e.id) continue;
			const existing = byKey.get(word);
			if (existing !== undefined) {
				if (existing === e || existing.cell || existing.parent !== undefined) continue;
				existing.parent = e.id;
				continue;
			}
			/** @type {Entity} */
			const part = {id: `name:${word}`, type: 'name', key: word, values: [spelling], count: 0, accepted: true, manual: false, parent: e.id};
			byKey.set(word, part);
			added.push(part);
		}
	}
	return [...list, ...added];
}

/**
 * The words of a full name that can stand as parts: lower case and as
 * written, in the order they appear in the first spelling with two or more.
 *
 * @param {Entity} e
 * @returns {Array<[string, string]>}
 */
function orderedNameParts(e) {
	for (const value of e.values) {
		const words = value.split(/\s+/).filter((w) => w.replace(/\./g, '').length > 2 && /^\p{Lu}/u.test(w));
		if (words.length < 2) continue;
		/** @type {Array<[string, string]>} */
		const out = [];
		const seen = new Set();
		for (const w of words) {
			const low = w.toLowerCase();
			if (seen.has(low)) continue;
			seen.add(low);
			out.push([low, w]);
		}
		return out;
	}
	return [];
}

/**
 * A detail the person typed in themselves ("we missed this one").
 *
 * @param {PiiType} type
 * @param {string} value
 * @returns {Entity|null}
 */
export function manualEntity(type, value) {
	const v = value.trim();
	const key = keyOf(type, v);
	if (!key) return null;
	return {id: type + ':' + key, type, key, values: [v], count: 0, accepted: true, manual: true};
}

/**
 * Each part of a multi-word name on its own ("Smith" for "John Smith"), as
 * the same person, when it can only be that one person: a surname two of
 * the names share is left alone.
 *
 * @param {Entity[]} entities
 * @returns {Map<string, string>} word (lower case) => entity id
 */
export function nameParts(entities) {
	/** @param {string} value the words of a name of two or more words, lower case, without initials */
	const partsOf = (value) => {
		const words = value.split(/\s+/).filter((w) => w.replace(/\./g, '').length > 2 && /^\p{Lu}/u.test(w));
		return words.length < 2 ? [] : words.map((w) => w.toLowerCase());
	};
	/** @type {Map<string, Set<string>>} */
	const owners = new Map();
	for (const e of entities) {
		if (e.type !== 'name' || !e.accepted) continue;
		for (const w of e.values.flatMap(partsOf)) owners.set(w, (owners.get(w) ?? new Set()).add(e.id));
	}
	/** @type {Map<string, string>} */
	const out = new Map();
	for (const [word, ids] of owners) {
		const [only] = ids;
		if (only !== undefined && ids.size === 1) out.set(word, only);
	}
	return out;
}

/**
 * The highest number each kind of detail has in a key: 2 for names when it
 * holds [Name 1] and [Name 2].
 *
 * @param {KeyEntry[]} entries
 * @returns {Map<string, number>}
 */
function highestNumbers(entries) {
	/** @type {Map<string, number>} */
	const next = new Map();
	for (const e of entries) {
		const n = Number(e.label.match(/ (\d+)\]$/)?.[1] ?? 0);
		next.set(e.type, Math.max(next.get(e.type) ?? 0, n));
	}
	return next;
}

/** @param {KeyEntry} entry @param {Entity} e */
function addValues(entry, e) {
	for (const v of e.values) if (!entry.values.includes(v)) entry.values.push(v);
}

/**
 * @param {Entity} e
 * @param {KeyEntry[]} entries
 * @param {Map<string, KeyEntry>} byId
 * @param {Map<string, number>} next
 * @param {string} text
 * @returns {KeyEntry} the next plain label of its kind, [Type N]
 */
function topEntry(e, entries, byId, next, text) {
	let n = (next.get(e.type) ?? 0) + 1;
	// A label the text already holds is passed over: putting back must not fill in one that was there from the start.
	while (text.includes(`[${LABELS[e.type]} ${n}]`)) n++;
	next.set(e.type, n);
	/** @type {KeyEntry} */
	const entry = {label: `[${LABELS[e.type]} ${n}]`, type: e.type, key: e.key, values: []};
	byId.set(e.id, entry);
	entries.push(entry);
	return entry;
}

/** @param {KeyEntry[]} entries @param {string} parentLabel @returns {Set<string>} */
function usedPartLetters(entries, parentLabel) {
	/** @type {Set<string>} */
	const used = new Set();
	for (const entry of entries) {
		if (entry.of !== parentLabel) continue;
		const m = entry.label.match(/([a-z])\]$/);
		if (m?.[1]) used.add(m[1]);
	}
	return used;
}

/**
 * @param {Entity} child
 * @param {string} parentLabel
 * @param {KeyEntry[]} entries
 * @param {Map<string, KeyEntry>} byId
 * @param {Map<string, string>} labels
 * @param {Set<string>} used
 * @param {string} text
 */
function addPartLabel(child, parentLabel, entries, byId, labels, used, text) {
	const existing = byId.get(child.id);
	if (existing !== undefined) {
		addValues(existing, child);
		labels.set(child.id, existing.label);
		return;
	}
	const letter = 'abcdefghijklmnopqrstuvwxyz'
		.split('')
		.find((candidate) => !used.has(candidate) && !text.includes(`${parentLabel.slice(0, -1)}${candidate}]`));
	if (letter === undefined) return;
	used.add(letter);
	/** @type {KeyEntry} */
	const entry = {label: `${parentLabel.slice(0, -1)}${letter}]`, type: child.type, key: child.key, values: [...child.values], of: parentLabel};
	byId.set(child.id, entry);
	entries.push(entry);
	labels.set(child.id, entry.label);
}

/**
 * @param {Entity[]} top
 * @param {Entity[]} accepted
 * @param {KeyEntry[]} entries
 * @param {Map<string, KeyEntry>} byId
 * @param {Map<string, string>} labels
 * @param {string} text
 */
function linkPartLabels(top, accepted, entries, byId, labels, text) {
	for (const parent of top) {
		const parentLabel = labels.get(parent.id);
		if (!parentLabel) continue;
		const order = new Map(orderedNameParts(parent).map(([word], index) => [word, index]));
		const children = accepted
			.filter((each) => each.parent === parent.id)
			.sort((a, b) => (order.get(a.key) ?? order.size) - (order.get(b.key) ?? order.size));
		const used = usedPartLetters(entries, parentLabel);
		for (const child of children) addPartLabel(child, parentLabel, entries, byId, labels, used, text);
	}
}

/**
 * Labels for the accepted details. A detail the key already has keeps its
 * label; a new one gets the next number of its kind, in the order given
 * (the order the details were first found). A single name part grouped with
 * a full name gets a linked label such as [Name 1a], in the order the parts
 * appear in that full name.
 *
 * @param {Entity[]} entities
 * @param {KeyFile|null} [key]
 * @param {string} [text] the text the labels go into: a label it already holds is passed over
 * @returns {{labels: Map<string, string>, key: KeyFile}}
 */
export function assignLabels(entities, key = null, text = '') {
	/** @type {KeyEntry[]} */
	const entries = (key?.entries ?? []).map((e) => ({...e, values: [...e.values]}));
	/** @type {Map<string, KeyEntry>} */
	const byId = new Map(entries.map((e) => [e.type + ':' + e.key, e]));
	const next = highestNumbers(entries);

	/** @type {Map<string, string>} */
	const labels = new Map();
	const accepted = entities.filter((each) => each.accepted);
	const top = accepted.filter((each) => !each.parent);
	for (const e of top) {
		const entry = byId.get(e.id) ?? topEntry(e, entries, byId, next, text);
		addValues(entry, e);
		labels.set(e.id, entry.label);
	}
	linkPartLabels(top, accepted, entries, byId, labels, text);

	return {labels, key: {kind: KEY_KIND, version: 1, created: key ? key.created : new Date().toISOString(), entries}};
}

/**
 * A pattern for one way of writing a detail: any run of spaces matches any
 * other, and it must not sit inside a longer word or number.
 *
 * @param {string} value
 */
const valuePattern = (value) => escapeRe(value.trim()).replace(/\s+/g, '\\s+');

/**
 * The matcher replaceAll() uses: every way of writing every accepted detail,
 * longest first so "John Smith" wins over "John". Built once per batch.
 *
 * @typedef {{re: RegExp, lookup: Map<string, string>}} Matcher
 *
 * @param {Entity[]} entities
 * @param {Map<string, string>} labels entity id => label
 * @returns {Matcher[]}
 */
export function buildMatchers(entities, labels) {
	/** @type {Map<string, string>} */
	const caseless = new Map();
	/** @type {Map<string, string>} */
	const exact = new Map();
	for (const e of entities) {
		const label = labels.get(e.id);
		if (!label) continue;
		for (const v of e.values) {
			const t = v.trim().replace(/\s+/g, ' ');
			if (t.length < 2) continue;
			// The first detail to claim a way of writing keeps it.
			const [map, k] = CASELESS.has(e.type) ? [caseless, t.toLowerCase()] : [exact, t];
			if (!map.has(k)) map.set(k, label);
		}
	}
	for (const [word, id] of nameParts(entities)) {
		const label = labels.get(id);
		if (label && !caseless.has(word)) caseless.set(word, label);
	}

	/** @type {Matcher[]} */
	const out = [];
	/** @param {Map<string, string>} map @param {string} flags */
	const make = (map, flags) => {
		const values = [...map.keys()].sort((a, b) => b.length - a.length);
		// One alternation per 1,500 values keeps each pattern a size every browser compiles.
		for (let i = 0; i < values.length; i += 1500) {
			const chunk = values.slice(i, i + 1500);
			const lookup = new Map(chunk.map((v) => [v, /** @type {string} */ (map.get(v))]));
			out.push({re: new RegExp(`(?<![\\p{L}\\p{N}])(?:${chunk.map(valuePattern).join('|')})(?![\\p{L}\\p{N}])`, flags), lookup});
		}
	};
	make(caseless, 'giu');
	make(exact, 'gu');
	return out;
}

/**
 * The places in `text` a matcher finds, without overlaps (the first matcher,
 * then the longer match, wins).
 *
 * @param {string} text
 * @param {Matcher[]} matchers
 * @returns {Array<{start: number, end: number, label: string}>}
 */
export function matchesIn(text, matchers) {
	/** @type {Array<{start: number, end: number, label: string}>} */
	const every = [];
	for (const {re, lookup} of matchers) {
		re.lastIndex = 0;
		for (const m of text.matchAll(re)) {
			if (m.index === undefined) continue;
			const norm = m[0].replace(/\s+/g, ' ');
			const label = lookup.get(norm) ?? lookup.get(norm.toLowerCase());
			if (label) every.push({start: m.index, end: m.index + m[0].length, label});
		}
	}
	// Where two overlap the longer one is kept, so a company ("Martinez Holdings Ltd")
	// wins over a person's surname inside it. sort() keeps the order among equals.
	/** @type {Array<{start: number, end: number, label: string}>} */
	const found = [];
	for (const m of every.sort((a, b) => (b.end - b.start) - (a.end - a.start))) {
		if (!found.some((f) => m.start < f.end && f.start < m.end)) found.push(m);
	}
	return found.sort((a, b) => a.start - b.start);
}

/**
 * `text` with every accepted detail replaced by its label.
 *
 * @param {string} text
 * @param {Matcher[]} matchers
 */
export function replaceAll(text, matchers) {
	let out = '';
	let at = 0;
	for (const m of matchesIn(text, matchers)) {
		out += text.slice(at, m.start) + m.label;
		at = m.end;
	}
	return out + text.slice(at);
}

/**
 * How many times each detail appears across `texts`, for the review list.
 *
 * @param {string[]} texts
 * @param {Matcher[]} matchers
 * @returns {Map<string, number>} label => count
 */
export function countLabels(texts, matchers) {
	/** @type {Map<string, number>} */
	const counts = new Map();
	for (const t of texts) for (const m of matchesIn(t, matchers)) counts.set(m.label, (counts.get(m.label) ?? 0) + 1);
	return counts;
}

/**
 * The key file's contents, checked. Throws a message the page can show.
 *
 * @param {string} json
 * @returns {KeyFile}
 */
export function parseKey(json) {
	/** @type {unknown} */
	let data;
	try {
		data = JSON.parse(json);
	} catch {
		data = null;
	}
	const raw = /** @type {{kind?: unknown, created?: unknown, entries?: unknown}|null} */ (data && typeof data === 'object' ? data : null);
	if (raw?.kind !== KEY_KIND || !Array.isArray(raw.entries)) throw new Error('That is not a key file made by piistrip.');
	const entries = raw.entries.map(keyEntry).filter((e) => e !== null);
	return {kind: KEY_KIND, version: 1, created: typeof raw.created === 'string' ? raw.created : new Date().toISOString(), entries};
}

/**
 * One entry of a key file, or null when it is not one this version can read.
 *
 * @param {unknown} e
 * @returns {KeyEntry|null}
 */
function keyEntry(e) {
	if (!e || typeof e !== 'object') return null;
	const {label, type, key, values, of} = /** @type {Record<string, unknown>} */ (e);
	if (typeof label !== 'string' || typeof type !== 'string' || !(type in LABELS)) return null;
	if (typeof key !== 'string' || !Array.isArray(values)) return null;
	/** @type {KeyEntry} */
	const entry = {label, type: /** @type {PiiType} */ (type), key, values: values.filter((v) => typeof v === 'string')};
	if (typeof of === 'string') entry.of = of;
	return entry;
}

/**
 * Where the labels the key knows are in `text`, each with the detail to put
 * back (the first way it was written), and the labels it does not know.
 *
 * @param {string} text
 * @param {KeyFile} key
 * @returns {{matches: Array<{start: number, end: number, label: string}>, unknown: string[]}}
 */
export function restoreMatches(text, key) {
	const byLabel = new Map(key.entries.map((e) => [e.label, e.values[0] ?? '']));
	/** @type {Array<{start: number, end: number, label: string}>} */
	const matches = [];
	/** @type {Set<string>} */
	const unknown = new Set();
	// A model often turns the straight apostrophe of "[Driver's license 1]" into a curly one.
	for (const m of text.matchAll(/\[[\p{L}'’ ]+ \d+[a-z]?\]/gu)) {
		const value = byLabel.get(m[0]) ?? byLabel.get(m[0].replaceAll('’', "'"));
		if (value === undefined) { unknown.add(m[0]); continue; }
		const start = /** @type {number} */ (m.index);
		matches.push({start, end: start + m[0].length, label: value});
	}
	return {matches, unknown: [...unknown]};
}
