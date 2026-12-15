// Matching spoken words against inventory, people and places. Pure functions:
// no database access, so the agent tools, the rule-based fallback and the tests
// all share one implementation.

const FILLER = new Set([
  'the',
  'a',
  'an',
  'my',
  'our',
  'some',
  'please',
  'of',
  'that',
  'this',
  'those',
  'these',
  'one',
]);
// Dropped from the end of a phrase as a second try: "RealSense cameras" -> "realsense".
const GENERIC = new Set(['camera', 'board', 'kit', 'sensor', 'unit', 'device', 'thing', 'lab', 'room']);

/** Lowercase, strip accents and punctuation, drop filler words, singularise. "The Carré labs" -> ["carre", "lab"]. */
export function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter((token) => token !== '' && !FILLER.has(token))
    .map((token) => (token.length > 3 && token.endsWith('s') && !token.endsWith('ss') ? token.slice(0, -1) : token));
}

/** How well `phrase` names something known by `names` (0 to 1). 1 is an exact name or alias. */
export function scoreNames(phrase: string[], names: string[][]): number {
  if (phrase.length === 0) return 0;
  const joined = phrase.join(' ');
  const compact = phrase.join('');
  if (names.some((name) => name.join(' ') === joined || name.join('') === compact)) return 1;

  const all = new Set(names.flat());
  const covered = phrase.filter((token) => all.has(token)).length;
  if (covered < phrase.length) return 0.6 * (covered / phrase.length);
  // Every spoken word is known. Better if a single name holds all of them.
  return names.some((name) => phrase.every((token) => name.includes(token))) ? 0.85 : 0.75;
}

function phraseVariants(spoken: string): string[][] {
  const full = tokens(spoken);
  const trimmed = [...full];
  while (trimmed.length > 1 && GENERIC.has(trimmed[trimmed.length - 1])) trimmed.pop();
  return trimmed.length === full.length ? [full] : [full, trimmed];
}

/** Best matches for `spoken`: everything within 0.1 of the top score, and at least 0.5. */
export function bestMatches<T>(
  spoken: string,
  things: T[],
  namesOf: (thing: T) => string[],
): { thing: T; score: number }[] {
  const variants = phraseVariants(spoken);
  const scored = things
    .map((thing) => {
      const names = namesOf(thing).map(tokens);
      return { thing, score: Math.max(...variants.map((variant) => scoreNames(variant, names))) };
    })
    .filter((entry) => entry.score >= 0.5);
  if (scored.length === 0) return [];
  const top = Math.max(...scored.map((entry) => entry.score));
  return scored.filter((entry) => entry.score >= top - 0.1).sort((a, b) => b.score - a.score);
}

export type ItemInfo = {
  _id: string;
  name: string;
  assetTag: string;
  aliases: string[];
  category: string;
  status: 'available' | 'on_loan' | 'maintenance' | 'retired';
  location: string | null;
  loanId: string | null;
  holderId: string | null;
  holder: string | null;
  dueAt: number | null;
};

export type Candidate = {
  itemId: string;
  name: string;
  assetTag: string;
  status: ItemInfo['status'];
  score: number;
  loanId: string | null;
  holder: string | null;
  dueAt: number | null;
  /** Whether this candidate can be picked for the requested action. */
  selectable: boolean;
};

export type ResolvedMention = {
  spoken: string;
  quantity: number;
  /** How many the user has to pick when clarification is needed. */
  pick: number;
  candidates: Candidate[];
  resolvedItemIds: string[];
  needsClarification: boolean;
  /** Nothing can be done for this mention (unknown item, or every match is unavailable). */
  blocked: boolean;
  note: string | null;
};

export function matchItems(spoken: string, items: ItemInfo[]): { item: ItemInfo; score: number }[] {
  return bestMatches(
    spoken,
    items.filter((item) => item.status !== 'retired'),
    (item) => [item.name, item.assetTag, ...item.aliases],
  )
    .map(({ thing, score }) => ({ item: thing, score }))
    .sort((a, b) => b.score - a.score || a.item.assetTag.localeCompare(b.item.assetTag));
}

function candidate(item: ItemInfo, score: number, selectable: boolean): Candidate {
  return {
    itemId: item._id,
    name: item.name,
    assetTag: item.assetTag,
    status: item.status,
    score,
    loanId: item.loanId,
    holder: item.holder,
    dueAt: item.dueAt,
    selectable,
  };
}

const label = (item: ItemInfo) => `${item.name} (${item.assetTag})`;

/** Check-out: resolve only when the available matches are exactly what was asked for. */
export function resolveForCheckOut(spoken: string, quantity: number, items: ItemInfo[]): ResolvedMention {
  const matches = matchItems(spoken, items);
  const base = { spoken, quantity, pick: quantity, resolvedItemIds: [] as string[] };
  if (matches.length === 0) {
    return {
      ...base,
      candidates: [],
      needsClarification: true,
      blocked: true,
      note: `I couldn't find "${spoken}" in the inventory.`,
    };
  }
  const candidates = matches.map(({ item, score }) => candidate(item, score, item.status === 'available'));
  const available = matches.filter(({ item }) => item.status === 'available');

  if (available.length === 0) {
    const why = matches
      .map(({ item }) =>
        item.status === 'on_loan'
          ? `${label(item)} is on loan to ${item.holder ?? 'someone'}`
          : `${label(item)} is in ${item.status}`,
      )
      .join('; ');
    return { ...base, candidates, needsClarification: true, blocked: true, note: `${why}.` };
  }
  if (available.length === quantity) {
    return {
      ...base,
      candidates,
      resolvedItemIds: available.map(({ item }) => item._id),
      needsClarification: false,
      blocked: false,
      note: null,
    };
  }
  if (available.length > quantity) {
    const names = available.map(({ item }) => label(item)).join(', ');
    const note =
      quantity === 1
        ? `Which "${spoken}" do you mean: ${names}?`
        : `Which ${quantity} do you mean by "${spoken}": ${names}?`;
    return { ...base, candidates, needsClarification: true, blocked: false, note };
  }
  const count = available.length;
  return {
    ...base,
    pick: count,
    candidates,
    needsClarification: true,
    blocked: false,
    note: `You asked for ${quantity}, but only ${count} ${count === 1 ? 'is' : 'are'} available. Take ${count === 1 ? 'that one' : 'those'}?`,
  };
}

/** Check-in: prefer the speaker's own open loans; ask before returning someone else's. */
export function resolveForCheckIn(
  spoken: string,
  quantity: number,
  items: ItemInfo[],
  viewerId: string,
): ResolvedMention {
  const matches = matchItems(spoken, items);
  const base = { spoken, quantity, pick: quantity, resolvedItemIds: [] as string[] };
  if (matches.length === 0) {
    return {
      ...base,
      candidates: [],
      needsClarification: true,
      blocked: true,
      note: `I couldn't find "${spoken}" in the inventory.`,
    };
  }
  const onLoan = matches.filter(({ item }) => item.status === 'on_loan' && item.loanId !== null);
  if (onLoan.length === 0) {
    return {
      ...base,
      candidates: matches.map(({ item, score }) => candidate(item, score, false)),
      needsClarification: true,
      blocked: true,
      note: `${matches.map(({ item }) => label(item)).join(', ')} ${matches.length === 1 ? 'is' : 'are'} not on loan.`,
    };
  }
  const mine = onLoan.filter(({ item }) => item.holderId === viewerId);
  if (mine.length === quantity) {
    return {
      ...base,
      candidates: mine.map(({ item, score }) => candidate(item, score, true)),
      resolvedItemIds: mine.map(({ item }) => item._id),
      needsClarification: false,
      blocked: false,
      note: null,
    };
  }
  if (mine.length > quantity) {
    return {
      ...base,
      candidates: mine.map(({ item, score }) => candidate(item, score, true)),
      needsClarification: true,
      blocked: false,
      note: `Which "${spoken}" are you returning?`,
    };
  }
  if (mine.length === 0) {
    const names = onLoan.map(({ item }) => `${label(item)} is on loan to ${item.holder ?? 'someone else'}`).join('; ');
    return {
      ...base,
      pick: Math.min(quantity, onLoan.length),
      candidates: onLoan.map(({ item, score }) => candidate(item, score, true)),
      needsClarification: true,
      blocked: false,
      note: `${names}. Are you returning ${onLoan.length === 1 ? 'it' : 'one'} for them?`,
    };
  }
  return {
    ...base,
    pick: mine.length,
    candidates: mine.map(({ item, score }) => candidate(item, score, true)),
    needsClarification: true,
    blocked: false,
    note: `You asked to return ${quantity}, but you only have ${mine.length} on loan. Return ${mine.length === 1 ? 'that one' : 'those'}?`,
  };
}

export type Named = { _id: string; name: string; aliases?: string[] };

/** A single confident match, or null (several matches or none). */
export function resolveNamed<T extends Named>(spoken: string, things: T[]): T | null {
  const matches = bestMatches(spoken, things, (thing) => [thing.name, ...(thing.aliases ?? [])]);
  return matches.length === 1 && matches[0].score >= 0.75 ? matches[0].thing : null;
}
