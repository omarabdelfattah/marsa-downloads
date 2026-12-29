// Makes titles.gz for Marsa from Wikidata, whose data is free for any use (CC0).
//   node ratings.mjs <out>
// One line for each film or series: its number at IMDb, f or s, the year, the
// Rotten Tomatoes score and page, then its names. The scores of IMDb are not in
// it: each Marsa gets those from IMDb itself.
import { writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const ask = async (select, least) => {
  const query = `PREFIX wd: <http://www.wikidata.org/entity/> PREFIX wdt: <http://www.wikidata.org/prop/direct/> PREFIX p: <http://www.wikidata.org/prop/> PREFIX ps: <http://www.wikidata.org/prop/statement/> PREFIX pq: <http://www.wikidata.org/prop/qualifier/> PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#> ${select}`;
  for (let i = 1; ; i++) {
    try {
      const r = await fetch('https://qlever.dev/api/wikidata', { method: 'POST', body: new URLSearchParams({ query }), headers: { Accept: 'text/tab-separated-values', 'User-Agent': 'ratings-list-builder/1.0' }, signal: AbortSignal.timeout(170000) });
      if (!r.ok) throw new Error(`answer ${r.status}`);
      const rows = (await r.text()).split('\n').slice(1).filter(Boolean).map((l) => l.split('\t').map((c) => /^"([^]*)"(@[\w-]+|\^\^.*)?$/.exec(c)?.[1].replace(/\\(.)/g, (_, x) => ('tnr'.includes(x) ? ' ' : x)) ?? c));
      if (rows.length < least) throw new Error(`only ${rows.length} rows`);
      return rows;
    } catch (e) {
      if (i === 4) throw e;
      await new Promise((d) => setTimeout(d, i * 10000));
    }
  }
};
const tt = 'FILTER(STRSTARTS(?i,"tt"))', of = '?x wdt:P345 ?i .';
const [series, episodes, years, names, first, scores, ids] = await Promise.all([
  ask(`SELECT DISTINCT ?i WHERE { ${of} ?x wdt:P31/wdt:P279* wd:Q5398426 . ${tt} }`, 40000),
  ask(`SELECT DISTINCT ?i WHERE { ${of} ?x wdt:P31/wdt:P279* wd:Q21191270 . ${tt} }`, 100000),
  ask(`SELECT ?i (MIN(YEAR(?d)) AS ?y) WHERE { ${of} { ?x wdt:P577 ?d } UNION { ?x wdt:P580 ?d } ${tt} } GROUP BY ?i`, 300000),
  ask(`SELECT DISTINCT ?i ?n WHERE { ${of} ?x rdfs:label ?n . ${tt} FILTER(LANG(?n) = "en" || LANG(?n) = "ar" || LANG(?n) = "tr" || LANG(?n) = "mul") }`, 400000),
  ask(`SELECT DISTINCT ?i ?n WHERE { ${of} ?x wdt:P1476 ?n . ${tt} }`, 200000),
  ask(`SELECT ?i ?s ?by ?at WHERE { ${of} ?x p:P444 ?v . ?v ps:P444 ?s . ?v pq:P447 wd:Q105584 . OPTIONAL { ?v pq:P459 ?by } OPTIONAL { ?v pq:P585 ?at } }`, 30000),
  ask(`SELECT DISTINCT ?i ?rt ?t WHERE { ${of} OPTIONAL { ?x wdt:P1258 ?rt } OPTIONAL { { ?x wdt:P4947 ?t } UNION { ?x wdt:P4983 ?t } } ${tt} FILTER(BOUND(?rt) || BOUND(?t)) }`, 200000),
]);
const isSeries = new Set(series.map((r) => r[0])), isEpisode = new Set(episodes.map((r) => r[0])), year = new Map(years.map((r) => [r[0], r[1]]));
const page = new Map(ids.filter((r) => /^(m|tv)\/[\w-]+$/.test(r[1] ?? '')).map((r) => [r[0], r[1]])), known = new Set(ids.map((r) => r[0])), score = new Map();
for (const [i, s, by, at = ''] of scores) {
  const n = /^(\d{1,3})\s?%$/.exec(s)?.[1];
  if (n && n <= 100 && (!by || by.includes('Q108403393')) && at >= (score.get(i)?.[1] ?? '')) score.set(i, [n, at]);
}
const called = new Map();
for (const [i, n] of [...names, ...first]) if (n && !isEpisode.has(i) && (known.has(i) || score.has(i))) called.set(i, (called.get(i) ?? new Set()).add(n.replace(/\s+/g, ' ').trim()));
if (called.size < 150000 || score.size < 20000) throw new Error(`Too little: ${called.size} titles, ${score.size} scores`);
const lines = [...called].map(([i, n]) => [i.slice(2), isSeries.has(i) ? 's' : 'f', /^\d{4}$/.test(year.get(i) ?? '') ? year.get(i) : '', score.get(i)?.[0] ?? '', page.get(i) ?? '', ...n].join('\t'));
const gz = gzipSync(`marsa-titles 1\n${lines.join('\n')}\n`, { level: 9 });
writeFileSync(process.argv[2], gz);
console.log(`${lines.length} titles, ${score.size} Rotten Tomatoes scores, ${page.size} pages, ${(gz.length / 1048576).toFixed(1)} MB`);
