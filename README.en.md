# OpenTriad

**[繁體中文](README.md) | [English](README.en.md)**

OpenTriad — the closed world of organised crime, opened: a preservation archive and cultural-history explainer. Fact and fiction, always labelled.

Live: https://opentriad.dawnstudio.app/

The archive is open. The Hong Kong chapter begins with [the origin of the Hung Mun](https://opentriad.dawnstudio.app/hung-mun), legend and archive side by side, and goes on to [the names and the road to Hong Kong](https://opentriad.dawnstudio.app/hong-kong-names), [the ranks and their numbers](https://opentriad.dawnstudio.app/ranks), [the thirty-six oaths](https://opentriad.dawnstudio.app/oaths), [Guan Yu and the City of Willows](https://opentriad.dawnstudio.app/guan-yu), [four words of the underworld](https://opentriad.dawnstudio.app/words), [how old the societies are](https://opentriad.dawnstudio.app/societies) and [Young and Dangerous, borrowed and invented](https://opentriad.dawnstudio.app/young-and-dangerous). [Korea: jopok](https://opentriad.dawnstudio.app/korea), [Vietnam: the Bình Xuyên](https://opentriad.dawnstudio.app/vietnam), [Australia: Chinese societies and local gangs](https://opentriad.dawnstudio.app/australia), [Britain: racecourse gangs, the Krays and the Richardsons](https://opentriad.dawnstudio.app/britain), [Canada: Chinese societies](https://opentriad.dawnstudio.app/canada), [Russia: vory v zakone](https://opentriad.dawnstudio.app/russia), [the Balkans: hajduks in song, a clan in court](https://opentriad.dawnstudio.app/balkans), [Mexico and Colombia: the ballad and the record](https://opentriad.dawnstudio.app/mexico-colombia), [India: Mumbai’s mills, the court file and the film](https://opentriad.dawnstudio.app/india), [the Philippines: prison gangs, outlaws and the record](https://opentriad.dawnstudio.app/philippines) and [Brazil: a prison, the PCC and the Mothers of May](https://opentriad.dawnstudio.app/brazil) come from the excavation queue. The Italy chapter begins with [the legend of the three Spanish knights](https://opentriad.dawnstudio.app/italy) and goes on to [the camorra, from police cockade to a trial in doubt](https://opentriad.dawnstudio.app/camorra) and [did the mafia grow out of the lemon groves?](https://opentriad.dawnstudio.app/sicily-lemons), the Japan chapter with [gamblers, pedlars and a losing hand](https://opentriad.dawnstudio.app/japan), and the America chapter with [one night, forty dead, and who counted](https://opentriad.dawnstudio.app/america), [The Godfather, sworn, invented and copied](https://opentriad.dawnstudio.app/godfather), [the Commission trial, a law and a verdict](https://opentriad.dawnstudio.app/commission-trial) and [the five families, three tellers and a date](https://opentriad.dawnstudio.app/five-families). The rest of these chapters and the other founding chapters are drafted and not published yet.

Static site. It uses anonymous analytics (PostHog, no cookies) and respects the browser's Do Not Track setting.

## Development

- Cards, sources, labels and the excavation queue are written only in `cards.json`; every count on the site is computed from it.
- A new card: add it to `cards.json` with its `chapter`, and set `card` on its queue entry if it has one; draw a 1200×630 `og-<slug>.png`; list the page in `dawn-chrome.json`; then run `node scripts/build.mjs`, `node scripts/dawn-chrome.mjs sync` and the shared `dawn-publish.mjs sync .`.
- Every claim wears one label and has at least one source. History and culture only: never how to join or do anything.
- Tests: `node --test tests/*.test.mjs`. A push to `main` deploys.
- After a deploy: `node scripts/check-live.mjs` compares every live page and link image with your checkout, and exits 1 on a difference.
