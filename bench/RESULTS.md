# Accuracy on public test sets

piistrip 0.3.3. Run it yourself: the top of `bench/accuracy.py` says how to fetch the two test sets.

A marked detail counts as found when piistrip's finds cover at least half of it, whatever label it got.
piistrip runs as it comes: the switches for every date and every web address are off.

## How to read these numbers

- **What it takes out is almost always right.** That is the design: rules and check digits, no AI, no guessing.
- **Numbers with a shape are found reliably**: cards, IBANs, emails, Social Security numbers, IP addresses.
- **Names are the hard part.** A name is found from a clue ("Dear", "Mr", "My name is", a sign-off, an email
  address) or from lists of known names. A name no list knows, with no clue around it, is missed.
- **English is strongest.** The second set shows it: other languages have fewer clue words and shorter name lists.
- **Addresses**: those written the usual US, UK, South African, German, French, Spanish, Italian and Dutch way are
  found; Presidio's set glues street shapes from many countries to random towns, which no rule fits.
- This is why piistrip shows you every find and asks you to read the stripped text before you send it.

## Presidio's sentences

`synth_dataset_v2.json` from Microsoft's presidio-research: 1,500 made-up English sentences.

### The kinds piistrip looks for

| Kind | Marked in the test set | Found | Share found |
|---|---:|---:|---:|
| Names | 857 | 512 | 60% |
| Street addresses | 598 | 229 | 38% |
| Postcodes | 37 | 19 | 51% |
| Phone numbers | 92 | 78 | 85% |
| Email addresses | 49 | 49 | 100% |
| Card numbers | 136 | 136 | 100% |
| IBANs | 21 | 20 | 95% |
| US Social Security numbers | 16 | 16 | 100% |
| US driving licences | 5 | 5 | 100% |
| IP addresses | 14 | 14 | 100% |
| **All of these** | **1825** | **1078** | **59%** |

Of the 1,292 details piistrip took out, 1,281 (99%) were marked as personal in the test set.

### Kinds the test set marks that piistrip leaves alone

| Kind | Marked in the test set | Taken out anyway | Share |
|---|---:|---:|---:|
| Countries, cities and states | 411 | 36 | 9% |
| Organisations | 250 | 11 | 4% |
| Dates and times | 119 | 24 | 20% |
| Job titles and "Dr." | 92 | 0 | 0% |
| Ages | 74 | 0 | 0% |
| Nationalities | 55 | 0 | 0% |
| Website addresses | 37 | 0 | 0% |

## Gretel's financial documents

The first 1,500 documents of the test split of `gretelai/synthetic_pii_finance_multilingual`: made-up contracts, statements, emails and forms in seven languages.

### The kinds piistrip looks for

| Kind | Marked in the test set | Found | Share found |
|---|---:|---:|---:|
| Names | 2616 | 1439 | 55% |
| First names | 81 | 46 | 57% |
| Surnames | 55 | 12 | 22% |
| Street addresses | 1128 | 687 | 61% |
| Email addresses | 367 | 354 | 96% |
| Phone numbers | 240 | 222 | 92% |
| Dates of birth | 65 | 48 | 74% |
| IBANs | 49 | 41 | 84% |
| Card numbers | 42 | 33 | 79% |
| US Social Security numbers | 41 | 34 | 83% |
| Routing numbers | 39 | 25 | 64% |
| Passport numbers | 33 | 23 | 70% |
| Driver's licenses | 25 | 13 | 52% |
| IP addresses (v4) | 32 | 31 | 97% |
| IP addresses (v6) | 53 | 31 | 58% |
| GPS coordinates | 24 | 22 | 92% |
| Passwords | 30 | 9 | 30% |
| API keys | 20 | 8 | 40% |
| **All of these** | **4940** | **3078** | **62%** |

Of the 4,333 details piistrip took out, 3,556 (82%) were marked as personal in the test set.

This set does not mark postcodes, tax and company numbers, vehicle numbers, or the address and phone number of a company. piistrip takes those out, and each one counts against this figure. Most of the rest are capitalised words in a form or contract that it took for a name.

### By language

| Language | Marked | Found | Share found |
|---|---:|---:|---:|
| English | 2246 | 1725 | 77% |
| German | 549 | 294 | 54% |
| Swedish | 482 | 221 | 46% |
| Italian | 474 | 253 | 53% |
| Dutch | 433 | 167 | 39% |
| Spanish | 390 | 186 | 48% |
| French | 366 | 232 | 63% |

### Kinds the test set marks that piistrip leaves alone

| Kind | Marked in the test set | Taken out anyway | Share |
|---|---:|---:|---:|
| Dates | 2418 | 24 | 1% |
| Companies | 1779 | 85 | 5% |
| Times | 400 | 0 | 0% |
| Dates with times | 14 | 0 | 0% |
| SWIFT codes | 58 | 0 | 0% |
| Bank account numbers without a label | 50 | 6 | 12% |
| PINs | 55 | 4 | 7% |
| Card security codes | 40 | 16 | 40% |
| Customer numbers | 52 | 7 | 13% |
| Employee numbers | 46 | 19 | 41% |
| User names | 14 | 2 | 14% |

