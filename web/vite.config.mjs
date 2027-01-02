/*
 *	Builds the website (index.html, app.mjs, engine/) into dist/.
 *
 *	The built page is sealed, and it is ONE file: the script, the styles,
 *	the fonts and the icon are all written into index.html. Its
 *	Content-Security-Policy then allows nothing to be loaded from anywhere,
 *	its own host included (`default-src 'none'`), and no request from its
 *	scripts (`connect-src 'none'`). The only script that may run is the one
 *	in the page, named by its hash.
 *
 *	The rule is set twice: as a <meta> tag in the page (works on any host,
 *	and from a file on disk) and as a response header in dist/_headers
 *	(Cloudflare Pages and Netlify read that file). A browser enforces both.
 *	scripts/check-seal.mjs checks the built page; CI runs it.
 *
 *	The guides (pages/) are written beside it. They hold no script at all.
 */

import { createHash } from 'node:crypto';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig } from 'vite';
import { GUIDES, guidePage, sitemap } from './pages/guides.mjs';
import { syncData } from './scripts/sync-data.mjs';

// Fresh copies of the name lists and rules for the build, the dev server and the tests.
syncData();

/**
 * What the page may do: run the one script written into it, and load nothing.
 *
 * @param {string} script the script in the page
 */
export function policy(script) {
	return [
		"default-src 'none'",
		"connect-src 'none'",
		`script-src 'sha256-${createHash('sha256').update(script).digest('base64')}'`,
		"style-src 'unsafe-inline'",
		"img-src data:",
		"font-src data:",
		"object-src 'none'",
		"base-uri 'none'",
		"form-action 'none'",
	].join('; ');
}

/**
 * Writes the script, styles and icon into index.html, drops their files, and seals the page.
 *
 * @returns {import('vite').Plugin}
 */
function sealed() {
	return {
		name: 'piistrip-sealed',
		apply: 'build',
		// writeBundle, not generateBundle: only here has Vite finished the script.
		writeBundle(options, bundle) {
			const dir = options.dir ?? 'dist';
			const page = /** @type {import('rollup').OutputAsset} */ (bundle['index.html']);
			let html = String(page.source);
			let script = '';
			for (const [name, file] of Object.entries(bundle)) {
				if (file.type === 'chunk') {
					if (script) throw new Error('The page must build to one script, found a second: ' + name);
					// "</script" inside the code would end the tag early.
					script = file.code.replace(/<\/script/gi, '<\\/script');
					html = html.replace(/<script\b[^>]*\bsrc="[^"]*"[^>]*><\/script>/, () => `<script type="module">${script}</script>`);
				} else if (name.endsWith('.css')) {
					html = html.replace(/<link\b[^>]*rel="stylesheet"[^>]*>/, () => `<style>${String(file.source)}</style>`);
				}
			}
			// Their text is in the page now.
			rmSync(join(dir, 'assets'), {recursive: true, force: true});
			const icon = readFileSync(new URL('./public/favicon.svg', import.meta.url), 'utf8');
			html = html.replace(/href="[^"]*favicon\.svg"/, () => `href="data:image/svg+xml,${encodeURIComponent(icon)}"`);
			// The rule goes in only now that the script it names is final.
			const rule = policy(script);
			for (const guide of GUIDES) writeFileSync(join(dir, guide.slug + '.html'), guidePage(guide, html));
			writeFileSync(join(dir, 'sitemap.xml'), sitemap());
			writeFileSync(join(dir, 'index.html'), html.replace('<!-- sealed -->', `<meta http-equiv="Content-Security-Policy" content="${rule}">`));
			// frame-ancestors only works as a header, so it is not in the <meta> tag.
			writeFileSync(join(dir, '_headers'), `/*\n  Content-Security-Policy: ${rule}; frame-ancestors 'none'\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: no-referrer\n`);
		},
	};
}

export default defineConfig({
	root: '.',
	base: './',
	plugins: [sealed()],
	build: {
		outDir: 'dist',
		emptyOutDir: true,
		// One script, with the name lists inside it, and the fonts inside the styles.
		modulePreload: false,
		cssCodeSplit: false,
		assetsInlineLimit: Number.MAX_SAFE_INTEGER,
		rollupOptions: {output: {codeSplitting: false}},
	},
	test: {
		include: ['test/**/*.test.mjs', 'test/**/*.test.js'],
		coverage: {
			// The rules both versions share, and the example makers. app.mjs is the page itself: it is tried in a browser.
			include: ['engine/*.mjs', 'samples.mjs'],
			reporter: ['text-summary'],
			// The floor: a change that leaves more of the rules untested fails.
			thresholds: {lines: 97, branches: 88},
		},
	},
});
