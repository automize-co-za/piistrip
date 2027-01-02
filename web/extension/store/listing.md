# Chrome Web Store: what to fill in

**Name and short description:** taken from `manifest.json`.

**Category:** Privacy & Security. **Language:** English.

**Description:**

> Paste into ChatGPT, Claude, Gemini or Copilot without handing over who it is about.
>
> When the text you paste holds personal details, piistrip asks first. Choose "Paste with labels" and Jennifer Martinez becomes [Name 1]. The AI can still follow who is who. Select its answer, click the piistrip button, and the real details are back.
>
> • Names, emails, phone numbers, card numbers, IBANs, and ID and tax numbers of the US and about 45 other countries
> • No AI inside: fixed rules, check digits and word lists
> • Nothing is sent anywhere, and there is no account
> • Free and open source (MIT)
>
> It does not find everything. On a public test set it found every card number, email address and US Social Security number, but only 60% of names and 38% of street addresses. Always read the text before you send it. It looks at pasted text, not at what you type or at files.
>
> Not made or endorsed by OpenAI, Anthropic, Google or Microsoft. Sponsored by Automize (automize.co.za).

**Single purpose:** Replace personal details in text pasted into AI chats with labels, and put them back in the answer.

**Why each permission:**

- `storage`: keeps the key (which label stands for which detail) in the browser's memory, so answers can be turned back. Session storage only.
- Access to chatgpt.com, claude.ai, gemini.google.com, copilot.microsoft.com and copilot.com: to hear a paste on those sites and insert the labelled text.

**Remote code:** No.

**Data use:** the extension handles what the store calls website content and personally identifiable information, on the user's computer only. None of it is collected, sold, shared or sent.

**Privacy policy:** https://github.com/automize-co-za/piistrip/blob/main/web/extension/PRIVACY.md

**Pictures:** `icons/128.png` and `store/screenshot.png` (1280 × 800).
