/*
 *
 *	Copyright (c) 2026 Capitol Hill Consulting (Proprietary) Limited.
 *	SPDX-License-Identifier: MIT
 *
 *	Find personal details in a piece of text.
 *
 *	Two kinds of finder:
 *
 *	  Numbers with a check built in (SA ID, NHS number, IBAN, card number)
 *	  and fixed shapes (email, UK National Insurance number, UK postcode,
 *	  phone). These are reliable: a match that fails its check is dropped.
 *
 *	  Names and street addresses, which have no shape (find-names.mjs,
 *	  find-addresses.mjs). They miss some and catch some that are not,
 *	  which is why the page shows every find for the person to accept or
 *	  reject before anything is written.
 *
 *	Every pattern and word list is in rules.json, which the Python package
 *	reads too. Kept line for line with src/piistrip/detect.py.
 *
 *	A caller that knows what a piece of text holds (a table cell under the
 *	header "Surname", say) can pass that as the `hint`: the whole piece is
 *	then that kind of detail. headerType() reads a header for it.
 *
 */


import { escapeRe, fill, labelGroup, LABELS, PRIORITY, RULES, spans, tailSpans } from './base.mjs';
import { CHECKS } from './checks.mjs';
import { findAddresses } from './find-addresses.mjs';
import { findNames } from './find-names.mjs';

export { LABELS };
export { isIban, isNhsNumber, isSaId, isUkNi, luhn } from './checks.mjs';

/** @typedef {import('./base.mjs').PiiType} PiiType */
/** @typedef {import('./base.mjs').Finding} Finding */

/**
 * The shapes of rules.json, ready to run: a pattern, whether its last group
 * is the detail, and the check a match must pass.
 */
const SHAPES = RULES.shapes.map((/** @type {{type: string, pattern: string, labels?: string[], group?: boolean, check?: string, weak?: boolean, option?: string}} */ rule) => {
	const check = rule.check ? CHECKS[rule.check] : undefined;
	if (rule.check && !check) throw new Error(`rules.json names a check that does not exist: ${rule.check}`);
	return {
		type: /** @type {PiiType} */ (rule.type),
		re: new RegExp(fill(rule.pattern.replaceAll('{labels}', rule.labels ? labelGroup(rule.labels) : '')), 'gu'),
		read: rule.group === true ? tailSpans : spans,
		weak: rule.weak === true,
		option: /** @type {'dates'|'urls'|'companies'|undefined} */ (rule.option),
		check,
	};
});

/**
 * Every personal detail found in `text`, without overlaps, in order.
 *
 * @param {string} text
 * @param {PiiType|null} [hint] what the whole text is, from its column header
 * @param {{dates?: boolean, urls?: boolean, companies?: boolean}} [options] also take out every date, every web address, every company name with a legal ending
 * @returns {Finding[]}
 */
export function detect(text, hint = null, options = {}) {
	const cell = hint ? wholeCell(text, hint) : null;
	if (cell) return cell;
	const names = findNames(text);
	const shapes = findShapes(text, options).map((f) => companyProper(f, names));
	return resolveOverlaps([...shapes, ...companyMentions(text, shapes), ...findAddresses(text), ...names]);
}

/**
 * The whole of a table cell as one find, because its column's header says
 * what it holds. Null when the cell is empty or too long to be one detail.
 *
 * @param {string} text
 * @param {PiiType} hint
 * @returns {Finding[]|null}
 */
function wholeCell(text, hint) {
	const value = text.trim();
	if (value.length < 2 || value.length > 200 || !/[\p{L}\p{N}]/u.test(value)) return null;
	const start = text.indexOf(value);
	// A finder with a check that takes the whole cell knows better than
	// the header: an "ID number" column cell that is an SA ID is an SA
	// ID, so it gets the same label as that number anywhere else.
	const own = detect(value).find((f) => f.start === 0 && f.end === value.length && PRIORITY[f.type] <= PRIORITY.sort_code);
	// The cell is taken whole, which covers whatever else is in it.
	return [{start, end: start + value.length, type: own ? own.type : hint, value, cell: true}];
}

const COMPANY_TAIL = new RegExp(fill(RULES.patterns.company_tail), 'u');
const COMPANY_JOINER = new RegExp(RULES.patterns.company_joiner, 'u');
const COMPANY_ROLES = new Set(RULES.words.company_roles);
const COMPANY_FAMILY = new Set(RULES.words.company_family);

/**
 * Whether the words in front of a joining word are not part of the company:
 * a person found as a name, or (before "of" and "for") a role such as
 * "Director". After "and" only a person is cut off, and not before "Sons" or "Co".
 *
 * @param {string} lead the words in front
 * @param {string} joiner "of", "for", "and" or "&"
 * @param {string} rest the words after
 * @param {boolean} aPerson `lead` is a name that was found
 */
function leadIsNotCompany(lead, joiner, rest, aPerson) {
	if (joiner === 'of' || joiner === 'for') return aPerson || lead.split(/\s+/).every((word) => COMPANY_ROLES.has(word.toLowerCase()));
	const next = (rest.split(/\s+/)[0] ?? '').replace(/[,.]+$/, '').toLowerCase();
	return aPerson && !COMPANY_FAMILY.has(next);
}

/**
 * A company find without a person or a role in front of it: "Jennifer
 * Martinez of Acme Ltd" and "Director of Acme Ltd" are "Acme Ltd"; "Bank of
 * Springfield Ltd" stays whole.
 *
 * @param {Finding} f
 * @param {Finding[]} names the names found in the text
 * @returns {Finding}
 */
function companyProper(f, names) {
	if (f.type !== 'company') return f;
	let start = f.start;
	let value = f.value;
	for (let m = COMPANY_JOINER.exec(value); m; m = COMPANY_JOINER.exec(value)) {
		const lead = value.slice(0, m.index);
		const rest = value.slice(m.index + m[0].length);
		const leadEnd = start + lead.length;
		const aPerson = names.some((n) => n.start === start && n.end === leadEnd);
		if (!leadIsNotCompany(lead, m[1] ?? '', rest, aPerson)) break;
		start += m.index + m[0].length;
		value = rest;
	}
	return start === f.start ? f : {start, end: f.end, type: 'company', value};
}

/**
 * A company found with its legal ending, where it is written without it:
 * "Acme Holdings" after "Acme Holdings (Pty) Ltd".
 *
 * @param {string} text
 * @param {Finding[]} shapes
 * @returns {Finding[]}
 */
function companyMentions(text, shapes) {
	const found = shapes.filter((f) => f.type === 'company');
	/** @type {Finding[]} */
	const out = [];
	for (const name of new Set(found.map((f) => f.value.replace(COMPANY_TAIL, '')))) {
		if (name.length < 3) continue;
		const re = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(name)}(?![\\p{L}\\p{N}])`, 'giu');
		for (const m of text.matchAll(re)) {
			if (!found.some((f) => f.start <= m.index && m.index < f.end)) out.push({start: m.index, end: m.index + m[0].length, type: 'company', value: m[0]});
		}
	}
	return out;
}

/**
 * The finds of the shapes: numbers with a check, fixed shapes, and details
 * that only count after their label.
 *
 * @param {string} text
 * @param {{dates?: boolean, urls?: boolean, companies?: boolean}} options
 * @returns {Finding[]}
 */
function findShapes(text, options) {
	/** @type {Finding[]} */
	const out = [];
	for (const shape of SHAPES) {
		if (shape.option && !options[shape.option]) continue;
		for (const [start, end, value] of shape.read(text, shape.re)) {
			if (shape.check && !shape.check(value)) continue;
			out.push(shape.weak ? {start, end, type: shape.type, value, weak: true} : {start, end, type: shape.type, value});
		}
	}
	return out;
}

/**
 * Keep one find where finds overlap: the one that comes first in PRIORITY,
 * then the longer.
 *
 * @param {Finding[]} findings
 * @returns {Finding[]}
 */
export function resolveOverlaps(findings) {
	// A weak find ranks just after the kinds that are only found by their label.
	const rank = (/** @type {Finding} */ f) => (f.weak ? PRIORITY.dob + 0.5 : PRIORITY[f.type]);
	const ranked = [...findings].sort((a, b) => rank(a) - rank(b) || (b.end - b.start) - (a.end - a.start) || a.start - b.start);
	/** @type {Finding[]} */
	const kept = [];
	for (const f of ranked) {
		if (f.end <= f.start) continue;
		if (kept.some((k) => f.start < k.end && k.start < f.end)) continue;
		kept.push(f);
	}
	return kept.sort((a, b) => a.start - b.start).map(({weak: _weak, ...f}) => f);
}

/** Header words for each kind of detail, checked in this order. A name comes last, after the words that rule a person out. */
const HEADER_RULES = RULES.headers.rules.map(([source, type]) => /** @type {[RegExp, PiiType]} */ ([new RegExp(source ?? '', 'u'), type]));
/** Header words that are about a company, a thing or a number, not a person ("Company name", "Employee number"). */
const HEADER_NOT_A_PERSON = new RegExp(RULES.headers.not_a_person, 'u');
const HEADER_PERSON = new RegExp(RULES.headers.person, 'u');

/**
 * What a column holds, from its header: "Surname" → name, "ID number" → id.
 * Null when the header does not say.
 *
 * @param {string} header
 * @returns {PiiType|null}
 */
export function headerType(header) {
	const h = header.trim().toLowerCase().replace(/[_.]+/g, ' ').replace(/\s+/g, ' ');
	if (!h) return null;
	const rule = HEADER_RULES.find(([re]) => re.test(h));
	if (rule) return rule[1];
	return !HEADER_NOT_A_PERSON.test(h) && HEADER_PERSON.test(h) ? 'name' : null;
}
