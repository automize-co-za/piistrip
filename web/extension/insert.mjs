/*
 *	Copyright (c) 2027 Capitol Hill Consulting (Proprietary) Limited.
 *	SPDX-License-Identifier: MIT
 *
 *	Puts text where the person was typing: a plain text box, or the rich
 *	editors the AI chats use (ProseMirror, Quill, Lexical).
 */

/** @typedef {HTMLTextAreaElement|HTMLInputElement|HTMLElement} Editor */

/** @param {unknown} node @returns {node is HTMLTextAreaElement|HTMLInputElement} */
const isBox = (node) => node instanceof HTMLTextAreaElement || (node instanceof HTMLInputElement && /^(text|search)$/.test(node.type));

/**
 * What is being pasted into, or null when it is not a place for text. A
 * password box is left alone.
 *
 * @param {Event} event
 * @returns {Editor|null}
 */
export function editorOf(event) {
	const target = event.composedPath()[0];
	if (isBox(target)) return target.readOnly || target.disabled ? null : target;
	const element = target instanceof Element ? target : target instanceof Node ? target.parentElement : null;
	const editable = element?.closest('[contenteditable]:not([contenteditable="false"])');
	return editable instanceof HTMLElement ? editable : null;
}

/**
 * Remembers the cursor or selection. The answer puts it back, because
 * pressing a button in the question moves it.
 *
 * @param {Editor} editor
 * @returns {() => void}
 */
export function keepPlace(editor) {
	if (isBox(editor)) {
		const {selectionStart, selectionEnd} = editor;
		return () => { editor.focus(); editor.setSelectionRange(selectionStart, selectionEnd); };
	}
	const selection = editor.ownerDocument.getSelection();
	const range = selection?.rangeCount ? selection.getRangeAt(0).cloneRange() : null;
	return () => {
		editor.focus();
		if (!selection || !range || !editor.contains(range.startContainer)) return;
		selection.removeAllRanges();
		selection.addRange(range);
	};
}

/**
 * Insert `text` at the cursor, as if it was pasted.
 *
 * @param {Editor} editor
 * @param {string} text
 * @returns {boolean} whether it went in
 */
export function insertText(editor, text) {
	if (!isBox(editor)) {
		// A rich editor has its own paste code, which keeps the lines apart. It says it took the paste by cancelling it.
		const data = new DataTransfer();
		data.setData('text/plain', text);
		const taken = !editor.dispatchEvent(new ClipboardEvent('paste', {clipboardData: data, bubbles: true, cancelable: true, composed: true}));
		if (taken) return true;
	}
	// execCommand is old, but it is the one way that keeps undo working and tells the page its text changed.
	return editor.ownerDocument.execCommand('insertText', false, text);
}
