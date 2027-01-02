/*
 *	Checks that the built page (dist/) is sealed. Run after `npm run build`:
 *
 *		node scripts/check-seal.mjs
 *
 *	It fails when the page could load or send anything: a rule that allows
 *	the page's own host or any other, a script the rule does not name, or
 *	anything in the page that points at a file to fetch.
 */

import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { GUIDE_POLICY, GUIDES } from '../pages/guides.mjs';

const dist = new URL('../dist/', import.meta.url);
const html = readFileSync(new URL('index.html', dist), 'utf8');
const headers = readFileSync(new URL('_headers', dist), 'utf8');
/** @type {string[]} */
const wrong = [];

const rule = /<meta http-equiv="Content-Security-Policy" content="([^"]*)">/.exec(html)?.[1] ?? '';
if (!rule) wrong.push('index.html has no Content-Security-Policy tag');
if (!headers.includes(`Content-Security-Policy: ${rule}; frame-ancestors 'none'`)) wrong.push('_headers does not carry the same rule as the page');

/** What each part of the rule must say, word for word. */
const MUST = {
	'default-src': "'none'",
	'connect-src': "'none'",
	'style-src': "'unsafe-inline'",
	'img-src': 'data:',
	'font-src': 'data:',
	'object-src': "'none'",
	'base-uri': "'none'",
	'form-action': "'none'",
};
const parts = Object.fromEntries(rule.split('; ').map((part) => [part.split(' ')[0], part.split(' ').slice(1).join(' ')]));
for (const [name, value] of Object.entries(MUST)) {
	if (parts[name] !== value) wrong.push(`${name} must be ${value}, found ${parts[name] ?? 'nothing'}`);
}
for (const name of Object.keys(parts)) {
	if (name !== 'script-src' && !(name in MUST)) wrong.push('Unexpected part in the rule: ' + name);
}

const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\b[^>]*>/gi)];
if (scripts.length !== 1) wrong.push(`The page must hold one script, found ${scripts.length}`);
for (const [, attributes, code] of scripts) {
	if (/\bsrc=/.test(attributes)) wrong.push('A script is loaded from a file');
	const hash = `'sha256-${createHash('sha256').update(code).digest('base64')}'`;
	if (parts['script-src'] !== hash) wrong.push('script-src does not name the script in the page');
}

/**
 * Nothing in a page may point at a file to load. Links a person clicks (<a href>) and the canonical address are not loads.
 *
 * @param {string} name
 * @param {string} page
 */
function checkLoads(name, page) {
	const tags = page.replace(/<script\b[\s\S]*?<\/script\b[^>]*>/gi, '').replace(/<style\b[\s\S]*?<\/style\b[^>]*>/gi, '');
	for (const [tag] of tags.matchAll(/<(?:link|img|iframe|source|video|audio|embed|object|script)\b[^>]*>/gi)) {
		const target = /\b(?:href|src|srcset|data)="([^"]*)"/i.exec(tag)?.[1];
		if (target !== undefined && !target.startsWith('data:') && !/rel="canonical"/.test(tag)) wrong.push(`${name} loads a file: ` + tag.slice(0, 120));
	}
}
checkLoads('The page', html);

// The guides are for reading: no script, and a rule that allows none.
for (const {slug} of GUIDES) {
	const guide = readFileSync(new URL(slug + '.html', dist), 'utf8');
	if (!guide.includes(`<meta http-equiv="Content-Security-Policy" content="${GUIDE_POLICY}">`)) wrong.push(slug + ' does not carry the rule for guides');
	if (/<script\b|\son[a-z]+=/i.test(guide.replace(/<style\b[\s\S]*?<\/style\b[^>]*>/gi, ''))) wrong.push(slug + ' holds a script');
	checkLoads(slug, guide);
}
for (const [, target] of html.matchAll(/url\(\s*["']?([^"')]*)/g)) {
	if (!target.startsWith('data:') && !target.startsWith('#')) wrong.push('The styles load a file: ' + target.slice(0, 80));
}
if (/@import\b/.test(html.match(/<style\b[\s\S]*?<\/style\b[^>]*>/)?.[0] ?? '')) wrong.push('The styles import another style sheet');

if (html.includes('__VITE_')) wrong.push('The script holds a build marker that was never filled in, so it will fail when it runs');

const extra = readdirSync(dist).filter((name) => /\.(?:js|mjs|css|woff2?)$/.test(name) || name === 'assets');
if (extra.length) wrong.push('dist/ holds files the page should carry inside it: ' + extra.join(', '));

if (wrong.length) {
	console.error('The built page is NOT sealed:\n  ' + wrong.join('\n  '));
	process.exit(1);
}
console.log('The built page is sealed: one file, nothing to load, nothing to send.');
