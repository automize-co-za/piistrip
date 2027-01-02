/*
 *	The guides (pages/): every example they show is what piistrip really
 *	gives, and every address they link to on this site exists.
 */

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { restoreText, stripText } from '../engine/index.mjs';
import { guideBody, guidePage, GUIDES, sitemap } from '../pages/guides.mjs';

/** @param {string} html */
const plain = (html) => html.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&');

/** @param {string} html @param {string} kind */
const marked = (html, kind) => new Map([...html.matchAll(new RegExp(`<(pre|td) data-${kind}="(\\w+)">([\\s\\S]*?)</\\1>`, 'g'))].map((m) => [m[2], plain(m[3])]));

const HOME = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

describe.each(GUIDES)('$slug', ({slug, title, description}) => {
	const body = guideBody(slug);
	const examples = marked(body, 'example');
	const results = marked(body, 'result');

	it('has a result for every example', () => {
		expect([...results.keys()]).toEqual([...examples.keys()]);
		// Every guide shows piistrip at work, in a pair or in Python (tests/test_guides.py runs those).
		expect(examples.size + (body.match(/<pre data-python>/g) ?? []).length).toBeGreaterThan(0);
	});

	it.each([...examples])('shows what piistrip makes of "%s", and it goes back', async (name, text) => {
		const stripped = await stripText(text);
		expect(stripped.text).toBe(results.get(name));
		expect(restoreText(stripped.text, stripped.key).text).toBe(text);
	});

	it('links only to pages of this site that exist', () => {
		const known = new Set(['/', ...GUIDES.map((guide) => '/' + guide.slug)]);
		for (const [, href] of body.matchAll(/href="(\/[^"#]*)"/g)) expect(known).toContain(href);
	});

	it('fits what a search engine shows', () => {
		expect(title.length).toBeLessThanOrEqual(60);
		expect(description.length).toBeLessThanOrEqual(170);
	});

	it('is linked from the home page and listed in the sitemap', () => {
		expect(HOME).toContain(`href="/${slug}"`);
		expect(sitemap()).toContain(`<loc>https://piistrip.com/${slug}</loc>`);
	});
});

it('a guide takes its header from the home page, with links that work from another address', () => {
	const page = guidePage(GUIDES[0], HOME.replace('</head>', '<style>a{}</style></head>'));
	expect(page).toContain('href="/#how"');
	expect(page).not.toMatch(/href="(#|\.\/)/);
});
