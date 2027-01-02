/*
 *	Copyright (c) 2027 Capitol Hill Consulting (Proprietary) Limited.
 *	SPDX-License-Identifier: MIT
 *
 *	Builds the Chrome extension (extension/) into dist-extension/:
 *
 *		npm run extension
 *
 *	Each script becomes one file with everything inside it. The build fails
 *	when a built script holds a way to send something: the promise "nothing
 *	is sent" is checked on the code that ships, not on what we meant.
 */

import { cpSync, readFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { syncData } from './sync-data.mjs';

const from = new URL('../extension/', import.meta.url);
const to = new URL('../dist-extension/', import.meta.url);

/** Ways a script can reach the network. */
const SENDS = /\bfetch\s*\(|XMLHttpRequest|\bWebSocket\b|EventSource|sendBeacon|WebTransport|RTCPeerConnection|importScripts|new Image\b|\.src\s*=/;

syncData();
rmSync(to, {recursive: true, force: true});
for (const name of ['manifest.json', 'popup.html', 'popup.css', 'icons']) cpSync(new URL(name, from), new URL(name, to), {recursive: true});

for (const name of ['background', 'content', 'popup']) {
	await build({
		configFile: false,
		logLevel: 'warn',
		root: fileURLToPath(from),
		build: {
			outDir: fileURLToPath(to),
			emptyOutDir: false,
			target: 'chrome111',
			rollupOptions: {
				input: fileURLToPath(new URL(name + '.mjs', from)),
				output: {format: name === 'popup' ? 'es' : 'iife', entryFileNames: name + '.js', codeSplitting: false},
			},
		},
	});
	const found = SENDS.exec(readFileSync(new URL(name + '.js', to), 'utf8'));
	if (found) throw new Error(`${name}.js can send something: ${found[0]}`);
}
console.log('The extension is in web/dist-extension/. Nothing in it can send.');
