# OneLook JSON API — field notes

Unofficial, reverse-engineered notes from probing the endpoints onelook.com itself calls (verified 2026-12-17). OneLook publishes no API documentation; this can change without notice.

## Hosts

| Base URL | Notes |
|---|---|
| `https://api.onelook.com` | Direct API host used by OneLook's own Idea Map (`/thesaurus/viz/viz.html`). Returns `access-control-allow-origin: *` and `cache-control: no-transform, max-age=604800`. No bot challenge. |
| `https://www.onelook.com/api` | CloudFront-fronted mirror of the same API; identical payloads. |

Both serve `/words` and `/sug`; `api.onelook.com` also exposes `/sentences` (POST). Requests need no key or cookies. HTML pages on `www.onelook.com` (e.g. `/?w=...`) are behind a bot challenge — the JSON API is not.

Response headers from `api.onelook.com`:

```
access-control-allow-origin: *
cache-control: no-transform, max-age=604800
content-type: application/json
allow: HEAD,GET,OPTIONS   (on OPTIONS)
```

## Endpoints

| Endpoint | Method | Purpose |
|---|---|---|
| `/words` | GET | Main endpoint: dictionary lookups, pattern search, reverse dictionary, thesaurus, rhymes, relation queries, usage examples, clusters |
| `/sug` | GET | Autocomplete / spelling-suggestion endpoint |
| `/sentences` | POST | Full-sentence similarity search (used by `example_sentences.js`); returned HTTP 503 during testing |
| anything else | — | Returns `{"code":404,"message":"HTTP 404 Not Found"}` |

## `/words` response shape

A JSON array of objects. Common fields:

```json
[
  {
    "word": "happy",
    "score": 165077,
    "numSyllables": 2,
    "tags": ["adj", "v", "pron:HH AE1 P IY0 "],
    "defs": ["adj\tHaving a feeling arising from ...", "u\tFeeling pleasure ... [joyful, cheerful]"]
  }
]
```

- `score` — relevance/rank; much larger scores appear in reverse-dictionary results.
- `defs` — array of `"<pos>\t<definition>"`. POS codes seen: `n`, `v`, `adj`, `adv`, `u` (thesaurus-style "related" gloss, often ending with `[synonyms]`).
- `tags` — mixed metadata; prefix tags carry structured data (see `md` flags below).
- `numSyllables` — present when `md` includes `s`.
- Results are ordered by OneLook; exact/fuzzy neighbours appear together (`sp=happy` returns happy, sappy, harpy, …).

## `/words` parameters

### Query input (combine freely; `sp` + `ml` = `pattern:meaning`)

| Param | Meaning | Example |
|---|---|---|
| `sp` | Spelling pattern / word lookup | `sp=happy`, `sp=bl?ck`, `sp=bl*`, `sp=*ness` |
| `ml` | "Means like": description, synonyms, reverse dictionary | `ml=a+feeling+of+great+happiness`, `ml=happy` |
| `sl` | Sound constraint (see `sl` syntax below) | `sl=cat`, `sl=rhy:cat`, `sl=pp:???` |
| `rel_*` | Datamuse-compatible relation queries (see table) | `rel_syn=happy`, `rel_ant=happy` |
| `topics` | Topical relevance boost; used with `ml` | `ml=happy&topics=Happiness` |
| `pos` | Filter/rank by part of speech (`adj`, `n`, `v`, `adv`) | `ml=happy&pos=n` |
| `max` | Result limit; default **100**, `max=0` → `[]`, capped at 1000 | `max=20` |
| `v` | Language index. Omit (or `v=ol_gte2`) for English; `v=es` for Spanish | `v=es&ml=feliz` |
| `qe` | Query expansion. `qe=ml` prepends an echo entry `{word: <query>, score: 2147483647, tags: ["query", ...]}` | `ml=happy&qe=ml` |
| `awv` | With comma-separated `ml` examples, reranks toward the example words themselves | `ml=bicycle,+motorcycle,+scooter&awv=1` |
| `rand`, `rel_cls` | Random sample from a concept cluster id | `rel_cls=3494&rand=1` |
| `arhy` | With `sl=<word>`: rhyme lookup (top score 100) | `arhy=1&sl=cat` |
| `senseid` | Sense-specific lookup; result list changes to sense-like ranking | `ml=happy&senseid=1` |
| `k` | Analytics/tracking key (does not affect results) | `k=olthes_r1` |
| `rif`, `nonorm`, `relref`, `result_idx`, `loc`, `sortby`, `sorttopn`, `f_*` | Accepted but had no observable effect on `/words` output (the frontend builds equivalent `sp`/`sl`/`topics` params itself) | |

Invalid values can return HTTP 500 with `{"code":500,"message":"There was an error processing your request... (ID ...)"}` (e.g. `v=en`).

### `sp` pattern syntax (verified)

| Syntax | Meaning | Example | Result sample |
|---|---|---|---|
| `*` | Any run of letters (including zero) | `blue*`, `*bird`, `*lueb*` | prefix/suffix/infix matches |
| `?` or `_` | Exactly one letter | `bl?ck` | black, block, blick… |
| `#` | Any English consonant | `tra#t` | tract, trant, trapt… (not "trait") |
| `@` | Any English vowel (incl. y) | `abo@t` | about, a boot |
| `,` | Combine patterns (OR) | `?????,*y*` | 5-letter words containing y |
| `//…//` | Unscramble/anagram group | `//soulbeat`, `re//teeprsn`, `//blabrcs//e`, `//we???` | absolute, bales out; represent; scrabble; power… |
| `-letters` | Exclude letters at end of pattern | `sp???-ei` | spurn, spurt, spark… (no e/i) |
| `+letters` | Restrict to letters at end of pattern | `*+ban` | words containing only b,a,n |
| `**word**` | Phrase/word-centric match | `**winter**` | winter, winter solstice, blackthorn winter… |
| space | Phrases | `ice cream`, `ice *` | ice cream, ice maiden… |

Case-insensitive (`sp=HAPPY` = `sp=happy`). The `pattern:meaning` syntax is parsed by the frontend and sent as `sp=<pattern>&ml=<meaning>` (e.g. `??lon` + `ml=synthetic fabric` → nylon). Site-only features like `expand:nasa` are handled by the web frontend, not the JSON API (`sp=expand:nasa` → `[]`).

### `sl` sound constraints

| Value | Meaning | Example |
|---|---|---|
| `<text>` | Sounds-like (phonetic) match, scores 100/95/90… | `sl=fonetic` → phonetic, phenetic, fanatic…; `sl=nite` → night, knight… |
| `rhy:<word>` | Near rhymes (scores ~90) | `sl=rhy:cat` → racket, rocket, racquet… |
| `stress:<pattern>` | Stress pattern (`1` = stressed, `0` = unstressed) | `ml=happy&sl=stress:10` |
| `vowels:<sound>` | Vowel sound (frontend sends the select value, e.g. `ball`) | `ml=happy&sl=vowels:ball` |
| `pp:<???>` | Syllable count (`?` per syllable) | `ml=happy&sl=pp:???` |

### `rel_*` relation queries (Datamuse-compatible)

`api.onelook.com/words` accepts the same `rel_*` parameters as the documented Datamuse API, and returns OneLook's richer fields (`tags`, `defs`, `f:` frequency, clusters, etc.) alongside them. Verified results matched `api.datamuse.com` for the same query.

| Param | Relation | Example query | Sample |
|---|---|---|---|
| `rel_syn` | Synonyms | `rel_syn=happy` | blessed, blissful, bright, content… |
| `rel_ant` | Antonyms | `rel_ant=happy` | sad, distressed, unhappy, dysphoric |
| `rel_rhy` | Perfect rhymes | `rel_rhy=cat` | flat, caveat, brat, pat… |
| `rel_nry` | Near rhymes | `rel_nry=happy` | fancy, carry, nasty, dandy… (empty for `cat`) |
| `rel_hom` | Homophones | `rel_hom=cat` | kat, catt, katt |
| `rel_cns` | Consonant match | `rel_cns=cat` | kite, cut, cot, kit |
| `rel_trg` | Triggers (associated words) | `rel_trg=happy` | birthday, sad, happiness… |
| `rel_jja` | Nouns modified by adjective | `rel_jja=happy` | life, ending, days… |
| `rel_jjb` | Adjectives describing noun | `rel_jjb=happy` | little, old, how… |
| `rel_spc` | "More specific"/related | `rel_spc=bird` | observe, call, cry… (matches Datamuse output) |
| `rel_gen` | More general | `rel_gen=bird` | hen, raptor, passerine… |
| `rel_com` | Comprises | `rel_com=car` | high, low, throttle, boot… |
| `rel_par` | Part of | `rel_par=car` | lift, airship, elevator… |
| `rel_bga` | Frequent followers (bigrams) | `rel_bga=happy` | to, ., and, in… |
| `rel_bgb` | Frequent predecessors | `rel_bgb=happy` | a, be, the, and… |
| `rel_wke` | Usage examples in sentences | `rel_wke=happy` | see "Usage examples" below |

`rel_syn`/`rel_ant` are a cleaner synonym/antonym interface than `ml=<word>` (which blends synonyms with broader reverse-dictionary matches).

### `md` metadata flags

`md` is a string of letter flags (e.g. `md=dsr`). Verified effects on `sp=happy`:

| Flag | Effect |
|---|---|
| `d` | Include `defs` array |
| `p` | Include POS tags in `tags` (`adj`, `v`, `n`, `u`, `prop`, …) |
| `f` | Frequency tag `f:48.232321` (per-million usage, Datamuse-style) |
| `s` | Include `numSyllables` |
| `r` | Pronunciation tag `pron:HH AE1 P IY0 ` (ARPAbet) |
| `q` | Like `r` plus `pronInfo` object: `{word, phones, segments:[{start,end,phones}]}` |
| `c` | Cluster data in `tags`: `cluster:<id>`, `cluster_distances:[[a,b,d],…]`, `cluster_top:[[id,?,score],…]`, `cluster_titles:{id:[title,title,short,subjectId]}`; also adds a shortened `defs` entry |
| `y` | Usage stats tags: `year_avg:1959.306`, `f_lyr:45.799`, `f_legal:4.623`, `f_etym:11.000`, `f_hu:270159.000` |
| `x` | Exposes `rel:{...}` JSON tag on the query echo for `rel_wke` (see below) |
| others (`a b e g h i j k l m n o t u v w z`) | No observable effect |

Flags combine (`md=dpfcy` is what the thesaurus frontend requests). Larger metadata sets are heavy — `md=c` adds multi-KB `cluster_distances` strings.

### `qe` / `awv` behavior details

- `ml=happy&qe=ml` returns `[{word:"happy", score:2147483647, tags:["query"]}, …]` then the normal results. Useful to detect the query echo — clients should skip entries tagged `query`.
- Without `qe`, `ml=happy` returns synonyms first (tagged `syn`, scores ~30,000,000) followed by broader related words.
- `ml=happy, joy` (comma list) is treated as a set of examples; `awv=1` reranks toward words similar to the example set (scores ~1,000,000 descending). The frontend adds `awv=1` only for such comma-separated queries.
- `max` default is 100 for `ml`/wildcard queries; an exact word returns all its fuzzy matches (e.g. 35 for `sp=happy`).
- `ml=happy&max=850` returned 452 results; `max=1000` returned 404 with `rif=1` and 452 without — no pagination cursor exists; `max` only truncates.

## `/sug` — autocomplete / spelling suggestions

```
GET https://api.onelook.com/sug?s=hap
GET https://api.onelook.com/sug?v=ol_gte2&s=hap
GET https://api.onelook.com/sug?v=ol_gte2_suggest&s=happpy
```

- Response: array of `{word, score, defs}` where `defs` holds a short `u` gloss line (e.g. `u\tFeeling pleasure or _contentment [joyful, cheerful, ...]`).
- Default length 10; `max` respected.
- `v=ol_gte2` (or omitted): prefix/autocomplete matches ordered by frequency (`hap` → hapless, happy, haphazard, haplessly, …).
- `v=ol_gte2_suggest`: fuzzy "did you mean" suggestions; `s=happpy` → happy, happy go lucky, very happy, …; `s=a test` also returns phrase matches. Scores are large synthetic numbers (~9999998).
- `s=happy` returns exact word plus phrases starting with it (`happy-go-lucky`, `happy medium`, `happy birthday`, …).
- `sug` does not accept `sp` (`sp=bl*` → `[]`).

## Spellcheck

```
GET https://api.onelook.com/words?k=olt_spellcheck&max=1&sp=happpy
```

Returns `[{"word":"happy","score":21042}]`. Multiple results can be requested with `max` (`recieve` → `recieve`, `relieve`, `decieve`…); unknown gibberish returns `[]`. Frontend uses this for "Did you mean?".

## Usage examples & word timeline (`rel_wke`)

```
GET https://api.onelook.com/words?max=50&nonorm=1&relref=wmd&qe=rel_wke&md=x&rel_wke=happy
```

- Normal `rel_wke=happy&max=N` returns example sentences as `word` strings encoded as

  ```
  q:<POS>:<source>:<sentence with <b>target</b> highlighted>
  ```

  e.g. `q:adj:david lynch:your friends will be very, very <b>happy</b> with you.`
  HTML entities appear (`&colon;` for `:`, `&amp;`, …). Multi-word queries use underscores (`rel_wke=ice_cream` → `d:bigram:...` entries). Adding `pos=adj` filters examples by target POS. `result_idx` selects a sense variant (results differed little in probes).

- With `qe=rel_wke&md=x`, the first element is a query echo whose `tags` include `"rel:{...}"` JSON:

  ```json
  {
    "word": "happy",
    "probs": {"pre_1800": 232.39, "1800": 244.27, "...": "...", "2010": 224.65, "_TOTAL_": 200.09},
    "mean_year": 1991.74,
    "first_year": 1587,
    "first_year_5books": 1711,
    "alt": {"pleased": ["pre_1800", "1800", ...], ...}
  }
  ```

  `probs` = mentions per million words per decade (matches the usage graph drawn by `example_sentences.js`).

- The official frontend also calls `POST /api/sentences?k=<key>&mode=<selector>` with body `{"query": "...", "selector": "...", "wke": true}` for "similar sentence" search. Every probe returned HTTP 503; endpoint shape is known from `https://www.onelook.com/thesaurus/example_sentences.js`.

## Concept clusters / subjects

- `md=c` attaches cluster data to each result:
  - `cluster:<id>` — primary cluster id.
  - `cluster_titles:{id:[title,title,short,subjectId]}` — maps ids to names + subject category ids (e.g. `3494` → `"Agreeableness or friendliness"`, subject `27`).
  - `cluster_distances:[[a,b,d],…]` and `cluster_top:[[id,-1,score],…]` — cluster graph weights.
- `rel_cls=<id>&rand=1&md=d&max=N` returns words from that cluster (scores descending from 1,000,000). `rand` without `rel_cls` had no effect.
- Subject index (from `https://www.onelook.com/thesaurus/subjects/`): ids 3–36 covering Society, Positive qualities (27), Negative qualities (33), Animals (17), Food (7), Music (2), etc. Querying `/words` with `topics=<Subject name>` alone returned `[]`; `topics` works as a boost combined with `ml` (e.g. `ml=happy&topics=Happiness`).
- `senseid` changes ranking to sense-style scores (1,000,000 descending). Its values come from data in the frontend results; not needed for most clients.

## Error responses

- 404 unknown path: `{"code":404,"message":"HTTP 404 Not Found"}`
- 405 wrong method: `{"code":405,"message":"HTTP 405 Method Not Allowed"}`
- 500 bad params (e.g. unsupported `v` value): `{"code":500,"message":"There was an error processing your request. It has been logged (ID ...)."}`
- Empty query (`/words`) → `200 []`.

## Quick curl reference

```bash
# definitions + pron + syllables
curl -sG 'https://api.onelook.com/words' --data-urlencode 'sp=serendipity' -d 'md=dsr' -d 'max=1'

# reverse dictionary
curl -sG 'https://api.onelook.com/words' --data-urlencode 'ml=a feeling of great happiness' -d 'md=d' -d 'max=5'

# pattern + meaning
curl -sG 'https://api.onelook.com/words' --data-urlencode 'sp=bl*' --data-urlencode 'ml=snow' -d 'md=d' -d 'max=5'

# synonyms / antonyms / rhymes
curl -sG 'https://api.onelook.com/words' --data-urlencode 'rel_syn=happy' -d 'md=dpf' -d 'max=10'
curl -sG 'https://api.onelook.com/words' --data-urlencode 'rel_ant=happy' -d 'max=10'
curl -sG 'https://api.onelook.com/words' --data-urlencode 'rel_rhy=cat' -d 'md=s' -d 'max=20'

# sounds like / syllables / stress
curl -sG 'https://api.onelook.com/words' --data-urlencode 'sl=fonetic' -d 'md=s' -d 'max=10'
curl -sG 'https://api.onelook.com/words' --data-urlencode 'ml=happy' -d 'sl=pp:???' -d 'max=10'

# usage examples + timeline
curl -sG 'https://api.onelook.com/words' --data-urlencode 'rel_wke=happy' -d 'qe=rel_wke' -d 'md=x' -d 'max=5'

# autocomplete / spelling suggestion
curl -sG 'https://api.onelook.com/sug' --data-urlencode 's=hap'
curl -sG 'https://api.onelook.com/sug' --data-urlencode 'v=ol_gte2_suggest' --data-urlencode 's=happpy'
```

## Implications for `onelook-mcp`

- Use `https://api.onelook.com` as the base URL: direct, CORS-enabled, unchallenged, 7-day cacheable.
- Implemented tools built on these findings:
  - `thesaurus` — `rel_syn` / `rel_ant` with definitions + frequency.
  - `find_rhymes` — `rel_rhy` (and `rel_nry` for near rhymes).
  - `sounds_like` — `sl=<word>` phonetic matches, or `sl=stress:` / `sl=pp:` constraints.
  - `usage_examples` — `rel_wke` sentences + `md=x&qe=rel_wke` timeline stats.
  - `word_suggestions` / spellcheck — `/sug` and `k=olt_spellcheck`.
  - `word_stats` — `md=fy` frequency, decade usage, lyrics/legal stats.
  - `related_words` — `rel_trg`, `rel_jja`, `rel_jjb`, `rel_hom`, `rel_cns`, and lexical relations.
  - `word_cluster` — `md=c` to resolve cluster metadata, then `rel_cls=<id>&rand=1&md=dpfc` for members.
  - `word_report` — composite definition, thesaurus, usage, stats, and optional rhymes/related words.
- Cross-cutting parameters: `language: "en" | "es"` maps to `v=ol_gte2` (or omitted for `rel_wke`) and `v=es`; `topics` boosts meaning searches (`ml`).
- Pattern operators `#`, `@`, `,`, `//`, `-`, `+` already work server-side through `sp`; documented in the `define_word` / `search_words` tool descriptions.
- Skip `qe=ml` query-echo entries (tagged `query`) if `qe` is ever enabled.
