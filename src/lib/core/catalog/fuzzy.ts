/**
 * Leichtgewichtige, fehlertolerante Suche für deutsche & kyrillische Lebensmittelnamen.
 * Kombiniert Umlaut-Normalisierung, wortbasierte Trefferstufen und Damerau-Levenshtein-Distanz
 * (erkennt Buchstabendreher wie "Apfle" -> "Apfel" oder Tippfehler wie "Kacki" -> "Kaki").
 */

export function normalizeSearchText(value: string): string {
  return value
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokenizeSearchText(normalized: string): string[] {
  return normalized ? normalized.split(' ').filter(Boolean) : [];
}

/**
 * Optimal String Alignment (Damerau-Levenshtein) mit frühem Abbruch bei > maxDist.
 * Zählt Einfügen, Löschen, Ersetzen und benachbarte Vertauschung jeweils als Distanz 1.
 */
export function damerauLevenshtein(a: string, b: string, maxDist: number): number {
  const lenA = a.length;
  const lenB = b.length;
  if (Math.abs(lenA - lenB) > maxDist) return maxDist + 1;
  if (a === b) return 0;
  if (lenA === 0) return lenB;
  if (lenB === 0) return lenA;

  let prevPrev = new Int16Array(lenB + 1);
  let prev = new Int16Array(lenB + 1);
  let curr = new Int16Array(lenB + 1);

  for (let j = 0; j <= lenB; j++) prev[j] = j;

  for (let i = 1; i <= lenA; i++) {
    curr[0] = i;
    let rowMin = curr[0];
    const ca = a.charCodeAt(i - 1);

    for (let j = 1; j <= lenB; j++) {
      const cb = b.charCodeAt(j - 1);
      const cost = ca === cb ? 0 : 1;
      let val = Math.min(
        (prev[j] ?? maxDist + 1) + 1,
        (curr[j - 1] ?? maxDist + 1) + 1,
        (prev[j - 1] ?? maxDist + 1) + cost
      );

      if (
        i > 1 &&
        j > 1 &&
        ca === b.charCodeAt(j - 2) &&
        a.charCodeAt(i - 2) === cb
      ) {
        val = Math.min(val, (prevPrev[j - 2] ?? maxDist + 1) + 1);
      }

      curr[j] = val;
      if (val < rowMin) rowMin = val;
    }

    if (rowMin > maxDist) return maxDist + 1;

    const tmp = prevPrev;
    prevPrev = prev;
    prev = curr;
    curr = tmp;
  }

  return prev[lenB] ?? maxDist + 1;
}

/** Kurze Wörter sind mit einem anderen Buchstaben meist ein anderes Lebensmittel ("coke", "cake"). */
function allowedTypos(tokenLength: number): number {
  if (tokenLength <= 4) return 0;
  if (tokenLength <= 7) return 1;
  return 2;
}

/**
 * Trefferstufen eines Suchworts. "Vollmilch" ist eine Milch, "Milchreis" nicht: Im Deutschen
 * trägt das Wortende die Bedeutung, daher zählt es mehr als der Wortanfang. Zutaten hinter
 * "mit", "aus", Komma oder Klammer zählen am wenigsten.
 */
const SCORE = {
  wholeName: 200,
  mainWord: 150,
  qualifiedWord: 140,
  headWord: 130,
  compoundEnd: 120,
  mainWordStart: 110,
  headWordStart: 100,
  detailWord: 70,
  inside: 50,
  detailWordStart: 45,
  detailInside: 30,
  oneTypo: 20,
  twoTypos: 12,
} as const;

/** Treffer in Aliasen liegen knapp unter demselben Treffer im Namen. */
const ALIAS_WEIGHT = 0.9;

const DETAIL_START = /[,(]|\s(?:mit|ohne|aus|in|im|von|für|auf|with|without|from|in|of)\s/i;

interface SearchTarget {
  name: string;
  tokens: string[];
  /** Anzahl der Wörter vor Zutaten- und Zubereitungsangaben. */
  headLength: number;
  /** Das Wort, das sagt, was es ist: deutsch das erste, englisch meist das letzte ("whole milk"). */
  mainIndex: number;
  /** Eine eigene Sorte ("coconut milk"), nicht das Lebensmittel selbst ("whole milk"). */
  qualified: boolean;
  /** Bestimmungswörter vor einem Bindestrich: "Milch" in "Milch-Getreide-Brei". */
  modifiers: Set<string>;
  /** Zusammengeschriebener Kopf, damit "Haferflocken" auch "Hafer Flocken" findet. */
  joinedHead: string;
}

/** Nachgestellte Angaben in englischen BLS-Namen: "Milk low-fat", "Apple peeled raw". */
const ENGLISH_DESCRIPTOR = /^(?:raw|fresh|low|fat|free|dry|cooked|[a-z]*[^e]ed|\d+)$/;

/** Vorangestellte Angaben, die nichts an der Sorte ändern. */
const ENGLISH_PLAIN = /^(?:whole|white|brown|fresh|raw|plain|cooked|boiled)$/;
const ENGLISH_MEASURE = /^(?:slice|piece|glass|cup) of /i;

const targetCache = new Map<string, SearchTarget>();

function getTarget(text: string, english = false): SearchTarget {
  const cacheKey = english ? `en:${text}` : text;
  let target = targetCache.get(cacheKey);
  if (!target) {
    const label = english ? text.replace(ENGLISH_MEASURE, '') : text;
    const name = normalizeSearchText(label);
    const head = tokenizeSearchText(normalizeSearchText(label.split(DETAIL_START, 1)[0] ?? ''));
    const mainIndex = english
      ? head.reduce((last, word, index) => (ENGLISH_DESCRIPTOR.test(word) ? last : index), 0)
      : 0;
    target = {
      name,
      tokens: tokenizeSearchText(name),
      headLength: head.length,
      mainIndex,
      qualified: head.slice(0, mainIndex).some((word) => !ENGLISH_PLAIN.test(word)),
      modifiers: new Set(Array.from(text.matchAll(/\p{L}+(?=-\p{L})/gu), ([word]) => normalizeSearchText(word))),
      joinedHead: head.join(''),
    };
    targetCache.set(cacheKey, target);
  }
  return target;
}

function scoreTypos(query: string, word: string): number {
  const maxDist = allowedTypos(query.length);
  if (maxDist === 0) return 0;
  // Compare both full word and prefix of similar length for partial typing + typo
  const dist = Math.min(
    damerauLevenshtein(query, word, maxDist),
    damerauLevenshtein(query, word.slice(0, query.length + 1), maxDist)
  );
  if (dist > maxDist) return 0;
  return dist <= 1 ? SCORE.oneTypo : SCORE.twoTypos;
}

/** Amtliche Namen stehen meist im Singular, gesucht wird oft im Plural ("Rosinen", "Kartoffeln"). */
function isSameWord(query: string, word: string): boolean {
  if (query === word) return true;
  return word.length >= 4 && query.startsWith(word) && /^(?:e|n|en|s)$/.test(query.slice(word.length));
}

function scoreWord(query: string, index: number, target: SearchTarget): number {
  const word = target.tokens[index] ?? '';
  const inHead = index < target.headLength;
  if (isSameWord(query, word) && !(inHead && target.modifiers.has(word))) {
    if (!inHead) return SCORE.detailWord;
    if (index !== target.mainIndex) return SCORE.headWord;
    return target.qualified ? SCORE.qualifiedWord : SCORE.mainWord;
  }
  if (word.startsWith(query) || isSameWord(query, word)) {
    if (!inHead) return SCORE.detailWordStart;
    return index === target.mainIndex ? SCORE.mainWordStart : SCORE.headWordStart;
  }
  if (!word.includes(query)) return 0;
  if (!inHead) return SCORE.detailInside;
  const isCompoundEnd = query.length >= 3 && word.length >= query.length + 3 && word.endsWith(query);
  return isCompoundEnd ? SCORE.compoundEnd : SCORE.inside;
}

function scoreToken(query: string, target: SearchTarget, typos: boolean): number {
  let best = 0;
  target.tokens.forEach((word, index) => {
    const score = scoreWord(query, index, target) || (typos ? scoreTypos(query, word) : 0);
    best = Math.max(best, score);
  });
  if (query.length < 5 || !target.joinedHead.startsWith(query)) return best;
  return Math.max(best, target.joinedHead === query ? SCORE.mainWord : SCORE.mainWordStart);
}

/**
 * Bewertet wie gut `query` zu einem Zielnamen + optionalen Aliasen passt.
 * Liefert 0, wenn ein Suchwort fehlt, sonst einen über Kataloge hinweg vergleichbaren Score bis 200.
 */
export function scoreFuzzyMatch(
  query: string,
  name: string,
  aliases: readonly string[] = [],
  typos = true,
  nameEn?: string
): number {
  const normQuery = normalizeSearchText(query);
  if (!normQuery) return 1;

  const target = getTarget(name);
  if (target.name === normQuery) return SCORE.wholeName;
  const aliasTargets = aliases.map((alias) => getTarget(alias));
  if (nameEn) aliasTargets.push(getTarget(nameEn, true));
  if (aliasTargets.some((alias) => alias.name === normQuery)) return SCORE.wholeName * ALIAS_WEIGHT;

  const queryTokens = tokenizeSearchText(normQuery);
  let total = 0;
  for (const token of queryTokens) {
    let best = scoreToken(token, target, typos);
    for (const alias of aliasTargets) {
      best = Math.max(best, scoreToken(token, alias, typos) * ALIAS_WEIGHT);
    }
    if (best === 0) return 0;
    total += best;
  }
  return total / queryTokens.length;
}
