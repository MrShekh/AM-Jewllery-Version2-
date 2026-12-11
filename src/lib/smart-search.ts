export interface WeightedSearchField {
  text: string | null | undefined;
  weight?: number;
}

const VOWELS = new Set(["a", "e", "i", "o", "u"]);

export function normalizeSearchText(input: string): string {
  return String(input || "")
    .toLowerCase()
    .replace(/[#\-_./,'()\[\]:;+]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function indianPhonetic(word: string): string {
  let w = String(word || "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
  if (!w) return "";

  w = w
    .replace(/bh/g, "v")
    .replace(/ph/g, "f")
    .replace(/sh/g, "s")
    .replace(/ch/g, "c")
    .replace(/kh/g, "k")
    .replace(/gh/g, "g")
    .replace(/jh/g, "j")
    .replace(/th/g, "t")
    .replace(/dh/g, "d")
    .replace(/wh/g, "v")
    .replace(/ck/g, "k")
    .replace(/kn/g, "n")
    .replace(/ee/g, "i")
    .replace(/oo/g, "u")
    .replace(/aa/g, "a")
    .replace(/ai/g, "e")
    .replace(/au/g, "o")
    .replace(/ou/g, "u")
    .replace(/w/g, "v")
    .replace(/z/g, "j")
    .replace(/q/g, "k")
    .replace(/x/g, "ks")
    .replace(/y/g, "i")
    .replace(/c/g, "k");

  // Collapse repeated adjacent letters (e.g. hassan -> hasan, ll -> l)
  return w.replace(/([a-z])\1+/g, "$1");
}

export function indianPhoneticSkeleton(word: string): string {
  const p = indianPhonetic(word);
  if (!p) return "";
  let out = p[0];
  for (let i = 1; i < p.length; i++) {
    const ch = p[i];
    if (!VOWELS.has(ch)) {
      out += ch;
    }
  }
  return out;
}

export function boundedEditDistance(a: string, b: string, maxDist: number): number {
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) > maxDist) return maxDist + 1;
  if (m === 0) return n;
  if (n === 0) return m;

  let prev = new Array<number>(n + 1);
  let curr = new Array<number>(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;

  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    let rowMin = curr[0];
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= n; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      const val = Math.min(
        prev[j] + 1,
        curr[j - 1] + 1,
        prev[j - 1] + cost
      );
      curr[j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) return maxDist + 1;
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[n];
}

function cleanQueryForSearch(query: string): string {
  let q = normalizeSearchText(query);
  // Treat "bag 247" or "bag #247" as "247" while leaving normal phrases like "bangle" untouched
  const bagMatch = /^bag\s+(\d[\w]*.*)$/i.exec(q);
  if (bagMatch) {
    q = bagMatch[1].trim();
  }
  return q;
}

function scoreTokenAgainstField(
  token: string,
  tokenPhon: string,
  tokenSkel: string,
  normField: string,
  words: string[],
  wordPhons: string[],
  wordSkels: string[]
): number {
  if (!normField) return 0;

  // 1. Exact & prefix direct matches (highest priority)
  if (normField === token) return 120;
  for (let i = 0; i < words.length; i++) {
    if (words[i] === token) return 105;
  }
  if (normField.startsWith(token)) return 95;
  for (let i = 0; i < words.length; i++) {
    if (words[i].startsWith(token)) return 85;
  }

  const isNumeric = /^\d+$/.test(token);

  // Single character non-numeric queries only match word starts or first phonetic consonant
  // so typing "s" shows "Subham" / "Shubham" without noisy middle-of-word hits.
  if (token.length === 1 && !isNumeric) {
    if (tokenPhon) {
      for (let i = 0; i < wordPhons.length; i++) {
        if (wordPhons[i].startsWith(tokenPhon)) return 72;
      }
    }
    return 0;
  }

  // 2. Indian phonetic match (e.g. suvam <-> subham <-> shubham)
  if (tokenPhon.length >= 2) {
    for (let i = 0; i < wordPhons.length; i++) {
      if (wordPhons[i] === tokenPhon) return 80;
    }
    for (let i = 0; i < wordPhons.length; i++) {
      if (wordPhons[i].startsWith(tokenPhon)) return 72;
    }
  }

  // 3. Phonetic skeleton exact match (e.g. poresh <-> paresh, jwelry <-> jewellery)
  if (token.length >= 3 && tokenSkel.length >= 2) {
    for (let i = 0; i < wordSkels.length; i++) {
      if (wordSkels[i] === tokenSkel) return 65;
    }
  }

  // 4. Direct substring anywhere (important for numbers like bag "247" or codes)
  if (normField.includes(token)) return 55;

  // 5. Phonetic skeleton prefix / phonetic substring
  if (token.length >= 3 && tokenSkel.length >= 2) {
    for (let i = 0; i < wordSkels.length; i++) {
      if (wordSkels[i].startsWith(tokenSkel)) return 52;
    }
  }
  if (tokenPhon.length >= 3) {
    for (let i = 0; i < wordPhons.length; i++) {
      if (wordPhons[i].includes(tokenPhon)) return 48;
    }
  }

  // 6. Typo tolerance (Levenshtein distance <= 1 for 4-6 chars, <= 2 for 7+ chars)
  if (token.length >= 4 && !isNumeric) {
    const maxDist = token.length >= 7 ? 2 : 1;
    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      const wp = wordPhons[i];
      const dRaw = boundedEditDistance(token, w, maxDist);
      if (dRaw <= maxDist) {
        return dRaw === 1 ? 45 : 32;
      }
      if (tokenPhon.length >= 4 && wp.length >= 3) {
        const dPhon = boundedEditDistance(tokenPhon, wp, 1);
        if (dPhon <= 1) return 42;
      }
      // Also check prefix of longer word (e.g. typing "jwelers" vs "jewellery")
      if (w.length > token.length) {
        const dPref = boundedEditDistance(token, w.slice(0, token.length), 1);
        if (dPref <= 1) return 38;
      }
    }
    if (tokenSkel.length >= 4) {
      for (let i = 0; i < wordSkels.length; i++) {
        if (wordSkels[i].length >= 3) {
          const dSkel = boundedEditDistance(tokenSkel, wordSkels[i], 1);
          if (dSkel <= 1) return 36;
        }
      }
    }
  }

  return 0;
}

export function scoreSearchCandidate(
  query: string,
  fields: WeightedSearchField[]
): number {
  const cleaned = cleanQueryForSearch(query);
  if (!cleaned) return 1;

  const tokens = cleaned.split(" ").filter(Boolean);
  if (tokens.length === 0) return 1;

  const preparedFields = fields
    .map((f) => {
      const norm = normalizeSearchText(f.text || "");
      const words = norm ? norm.split(" ").filter(Boolean) : [];
      return {
        weight: f.weight ?? 1,
        norm,
        words,
        wordPhons: words.map(indianPhonetic),
        wordSkels: words.map(indianPhoneticSkeleton),
      };
    })
    .filter((f) => f.norm.length > 0);

  if (preparedFields.length === 0) return 0;

  let totalScore = 0;
  for (const token of tokens) {
    const tokenPhon = indianPhonetic(token);
    const tokenSkel = indianPhoneticSkeleton(token);
    let bestTokenScore = 0;

    for (const field of preparedFields) {
      const base = scoreTokenAgainstField(
        token,
        tokenPhon,
        tokenSkel,
        field.norm,
        field.words,
        field.wordPhons,
        field.wordSkels
      );
      if (base > 0) {
        const weighted = base * field.weight;
        if (weighted > bestTokenScore) {
          bestTokenScore = weighted;
        }
      }
    }

    if (bestTokenScore === 0) {
      return 0;
    }
    totalScore += bestTokenScore;
  }

  // Bonus if full query matches start of highest-weight field
  const topField = preparedFields.reduce((best, f) =>
    f.weight > best.weight ? f : best
  );
  if (topField.norm.startsWith(cleaned)) {
    totalScore += 25 * topField.weight;
  }

  return totalScore;
}

export function smartFilterAndRank<T>(
  items: T[],
  query: string,
  getFields: (item: T) => WeightedSearchField[]
): T[] {
  const cleaned = cleanQueryForSearch(query);
  if (!cleaned) return items;

  const scored: Array<{ item: T; score: number; index: number }> = [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const score = scoreSearchCandidate(cleaned, getFields(item));
    if (score > 0) {
      scored.push({ item, score, index: i });
    }
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.index - b.index;
  });

  return scored.map((s) => s.item);
}
