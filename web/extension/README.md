# The piistrip browser extension

Paste text into ChatGPT, Claude, Gemini or Copilot. If it holds personal details, piistrip asks before the chat sees them: paste with labels such as [Name 1], paste as it is, or cancel. To put the details back, select the answer and click the piistrip button.

It uses the same rules as the rest of piistrip: no AI, no other packages, and no network code.

## Try it

Not in the Chrome Web Store yet. To run your own copy, in `web/`:

```
npm install
npm run extension          # builds web/dist-extension/
npm run test:extension     # tries it in a real browser (npx playwright install chromium, once)
```

Then open `chrome://extensions`, switch on **Developer mode**, choose **Load unpacked** and pick `web/dist-extension`.

## What keeps the details from the chat

- The extension hears the paste before the page's own code does, and stops it there.
- The question it shows gives only how many of each kind were found. The chat's code cannot look inside it.
- The real details come back only in the extension's own window, never in the chat's page, where the chat could read them.
- The key is kept in the browser's memory (`chrome.storage.session`). It is never written to disk unless you download it, and is gone when you close the browser.

## Limits

- **It is not sealed like piistrip.com.** There, your browser refuses every request. An extension works inside another site's page, so no such rule covers that part. What we offer instead: no network code, a build that fails if any appears, and open source.
- **It looks at pasted text only**, not at what you type, nor at files and pictures you add.
- **It does not find everything.** Read the text before you send it. On [piistrip.com](https://piistrip.com) you can check each detail and add what was missed.
- Another extension that reads your clipboard or your pages is outside our reach.

## The files

| File | What |
|---|---|
| `content.mjs` | Runs in the chat's page: hears the paste, asks, inserts |
| `ask.mjs`, `insert.mjs` | The question, and putting text into each kind of text box |
| `background.mjs` | Gives out the labels and writes the key |
| `popup.mjs` | The window under the toolbar button: puts the details back |
| `session-key.mjs` | Where the key is kept |
| `store/` | The words and picture for the Chrome Web Store |
