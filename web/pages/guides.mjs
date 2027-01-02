/*
 *	Copyright (c) 2026 Capitol Hill Consulting (Proprietary) Limited.
 *	SPDX-License-Identifier: MIT
 *
 *	The guides: reading pages beside the tool, each at its own address
 *	(piistrip.com/popia-and-ai). A guide's words are in pages/<slug>.html;
 *	its title and description are here. vite.config.mjs writes them into
 *	dist/ with the home page's own header, footer and styles.
 *
 *	A guide holds no script at all, and its rule allows none.
 *
 *	An example in a guide is a pair: <pre data-example="x"> is text put in,
 *	<pre data-result="x"> is what piistrip makes of it. test/guides.test.mjs
 *	runs every pair, so a guide cannot show a result piistrip does not give.
 */

import { readFileSync } from 'node:fs';

export const SITE = 'https://piistrip.com';

/** @typedef {{slug: string, title: string, description: string}} Guide */

/** @type {Guide[]} */
export const GUIDES = [
	{
		slug: 'remove-personal-data-before-chatgpt',
		title: 'How to remove personal data before using ChatGPT',
		description: 'Take names, emails, phone and ID numbers out of text before you paste it into ChatGPT, Claude or Gemini, and put them back in the answer. With a worked example.',
	},
	{
		slug: 'popia-and-ai',
		title: 'POPIA and AI: can you paste client data into ChatGPT?',
		description: 'What South Africa\'s POPIA says about putting client details into an AI chat: sections 10, 19, 21 and 72 in plain English, and how to send less.',
	},
	{
		slug: 'redact-pii-in-python',
		title: 'Redact PII in Python, and put it back',
		description: 'Remove personal data (PII) from text in Python before it goes to an LLM, and restore it in the answer. No model to download and no dependencies.',
	},
	{
		slug: 'piistrip-vs-presidio',
		title: 'piistrip vs Presidio: which PII tool to use',
		description: 'The same six sentences through piistrip and Presidio, with the real output of each, what each one missed, and when to pick which.',
	},
];

/** What a guide may do: show its own styles, font and icon. No script, nothing loaded, nothing sent. */
export const GUIDE_POLICY = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; object-src 'none'; base-uri 'none'; form-action 'none'";

/** @param {string} slug the guide's own words, as HTML */
export const guideBody = (slug) => readFileSync(new URL(`./${slug}.html`, import.meta.url), 'utf8');

/** @param {string} text */
const escape = (text) => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/**
 * One part of the built home page, its links made to work from another address.
 *
 * @param {string} home
 * @param {RegExp} part
 */
function shared(home, part) {
	const found = part.exec(home)?.[0];
	if (!found) throw new Error('The home page has no ' + part);
	return found.replaceAll('href="#', 'href="/#').replaceAll('href="./"', 'href="/"');
}

/**
 * A guide as a whole page.
 *
 * @param {Guide} guide
 * @param {string} home the built home page, which the header, footer, styles and icon come from
 */
export function guidePage(guide, home) {
	const title = escape(guide.title);
	const description = escape(guide.description);
	const address = `${SITE}/${guide.slug}`;
	return `<!doctype html>
<html lang="en">
<head>
	<meta charset="utf-8">
	<meta name="viewport" content="width=device-width, initial-scale=1">
	<meta http-equiv="Content-Security-Policy" content="${GUIDE_POLICY}">
	<meta name="referrer" content="no-referrer">
	<title>${title} | piistrip</title>
	<meta name="description" content="${description}">
	<link rel="canonical" href="${address}">
	${shared(home, /<link rel="icon"[^>]*>/)}
	<meta name="theme-color" content="#2a2f5b">
	<meta property="og:type" content="article">
	<meta property="og:site_name" content="piistrip">
	<meta property="og:url" content="${address}">
	<meta property="og:title" content="${title}">
	<meta property="og:description" content="${description}">
	<meta property="og:image" content="${SITE}/og.png">
	<meta name="twitter:card" content="summary_large_image">
	${shared(home, /<style>[\s\S]*?<\/style>/)}
</head>
<body>
	${shared(home, /<header class="site-nav">[\s\S]*?<\/header>/)}
	<main class="guide">
		<article class="container">
			<h1 class="hero-title">${title}</h1>
${guideBody(guide.slug)}
			<p class="guide-try"><strong>Try it now.</strong> Free, no sign-up, and your browser blocks the page from sending your text anywhere. <a class="btn btn-primary" href="/">Open piistrip</a></p>
		</article>
	</main>
	${shared(home, /<footer class="site-footer">[\s\S]*?<\/footer>/)}
</body>
</html>
`;
}

/** The addresses search engines should know. */
export function sitemap() {
	const urls = ['/', ...GUIDES.map(({slug}) => '/' + slug)];
	return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((url) => `\t<url><loc>${SITE}${url}</loc></url>`).join('\n')}
</urlset>
`;
}
