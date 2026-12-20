/**
 * Leichtgewichtige, fehlertolerante Suche für deutsche & kyrillische Lebensmittelnamen.
 * Kombiniert Umlaut-Normalisierung, Prefix-/Substring-Scoring und Damerau-Levenshtein-Distanz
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

function allowedTypos(tokenLength: number): number {
  if (tokenLength <= 3) return 0;
  if (tokenLength <= 6) return 1;
  return 2;
}

/**
 * Bewertet wie gut `query` zu einem Zielnamen + optionalen Aliasen passt.
 * Liefert 0 bei keinem Treffer, sonst einen positiven Relevanz-Score.
 */
export function scoreFuzzyMatch(
  query: string,
  name: string,
  aliases: readonly string[] = []
): number {
  const normQuery = normalizeSearchText(query);
  if (!normQuery) return 1;

  const normName = normalizeSearchText(name);
  const normAliases = aliases.map(normalizeSearchText).filter(Boolean);
  const nameTokens = tokenizeSearchText(normName);
  const aliasTokens = normAliases.flatMap(tokenizeSearchText);
  const allTokens = [...nameTokens, ...aliasTokens];
  const queryTokens = tokenizeSearchText(normQuery);

  let score = 0;

  if (normName === normQuery) score += 140;
  else if (normName.startsWith(normQuery)) score += 95;
  else if (normName.includes(normQuery)) score += 55;

  if (normAliases.some((a) => a === normQuery)) score += 115;
  else if (normAliases.some((a) => a.startsWith(normQuery))) score += 75;
  else if (normAliases.some((a) => a.includes(normQuery))) score += 45;

  let matchedCount = 0;
  for (const qToken of queryTokens) {
    let bestTokenScore = 0;

    for (const target of nameTokens) {
      if (target === qToken) {
        bestTokenScore = Math.max(bestTokenScore, 40);
      } else if (target.startsWith(qToken)) {
        bestTokenScore = Math.max(bestTokenScore, 30);
      } else if (target.includes(qToken)) {
        bestTokenScore = Math.max(bestTokenScore, 18);
      } else {
        const maxDist = allowedTypos(qToken.length);
        if (maxDist > 0) {
          // Compare both full word and prefix of similar length for partial typing + typo
          const prefixTarget =
            target.length > qToken.length + 1
              ? target.slice(0, qToken.length + 1)
              : target;
          const dist = Math.min(
            damerauLevenshtein(qToken, target, maxDist),
            damerauLevenshtein(qToken, prefixTarget, maxDist)
          );
          if (dist <= maxDist) {
            bestTokenScore = Math.max(bestTokenScore, dist === 1 ? 22 : 14);
          }
        }
      }
    }

    if (bestTokenScore === 0) {
      for (const target of aliasTokens) {
        if (target === qToken) {
          bestTokenScore = Math.max(bestTokenScore, 32);
        } else if (target.startsWith(qToken)) {
          bestTokenScore = Math.max(bestTokenScore, 24);
        } else if (target.includes(qToken)) {
          bestTokenScore = Math.max(bestTokenScore, 14);
        } else {
          const maxDist = allowedTypos(qToken.length);
          if (maxDist > 0) {
            const dist = damerauLevenshtein(qToken, target, maxDist);
            if (dist <= maxDist) {
              bestTokenScore = Math.max(bestTokenScore, dist === 1 ? 18 : 10);
            }
          }
        }
      }
    }

    if (bestTokenScore > 0) {
      matchedCount += 1;
      score += bestTokenScore;
    }
  }

  // Require all query tokens to match (exact, prefix, substring, or within typo budget)
  if (matchedCount < queryTokens.length) {
    // Allow single-word whole-string typo match against compact names (e.g. "Kacki" vs "Kaki")
    if (queryTokens.length === 1 && allTokens.length > 0) {
      const q = queryTokens[0];
      if (!q) return 0;
      const maxDist = allowedTypos(q.length);
      if (maxDist > 0) {
        for (const t of allTokens) {
          const dist = damerauLevenshtein(q, t, maxDist);
          if (dist <= maxDist) {
            return dist === 1 ? 18 : 10;
          }
        }
      }
    }
    return 0;
  }

  return score;
}
