// Turns what the agent (or the rule-based fallback) understood into a proposal
// the user confirms. Pure functions: the database is read once into a Snapshot.

import {
  bestMatches,
  matchItems,
  resolveForCheckIn,
  resolveForCheckOut,
  resolveNamed,
  tokens,
  type ItemInfo,
  type Named,
  type ResolvedMention,
} from './match';
import { WEEKDAYS, amsterdamParts, daysFromNow, formatDue } from './time';

export type Intent = 'check_out' | 'check_in' | 'query' | 'unknown';

/** What was said, before anything is matched against the database. */
export type Extraction = {
  intent: Intent;
  items: { spoken: string; quantity: number }[];
  /** "Returning everything I borrowed." */
  allMine: boolean;
  /** Name of the borrower as spoken; null when the speaker is the borrower. */
  borrower: string | null;
  destination: string | null;
  /** ISO date or date-time (Amsterdam wall clock), or null if no due date was said. */
  dueAt: string | null;
  dueText: string | null;
  queryAnswer: string | null;
};

export type Snapshot = {
  viewer: { _id: string; name: string };
  items: ItemInfo[];
  locations: Named[];
  users: { _id: string; name: string }[];
  now: number;
};

export type Proposal = {
  intent: Intent;
  items: ResolvedMention[];
  borrower: { spoken: string; userId: string | null; name: string | null } | null;
  destination: { spoken: string; locationId: string | null; name: string | null } | null;
  dueAt: number | null;
  dueText: string | null;
  /** True when no due date was said and the default loan length was used. */
  dueIsDefault: boolean;
  queryAnswer: string | null;
  clarificationQuestion: string | null;
  confidence: number;
};

export function buildProposal(
  extraction: Extraction,
  snapshot: Snapshot,
  dueAtMs: number | null,
  defaultLoanMs: number,
): Proposal {
  const proposal: Proposal = {
    intent: extraction.intent,
    items: [],
    borrower: null,
    destination: null,
    dueAt: null,
    dueText: extraction.dueText,
    dueIsDefault: false,
    queryAnswer: null,
    clarificationQuestion: null,
    confidence: 0,
  };

  if (extraction.intent === 'unknown') {
    proposal.clarificationQuestion =
      "I didn't catch a check-out, a return or a question. Try rephrasing, or use the Check out and Return buttons.";
    return proposal;
  }

  if (extraction.intent === 'query') {
    proposal.queryAnswer = extraction.queryAnswer?.trim() || "I couldn't answer that from the inventory.";
    proposal.confidence = 0.9;
    return proposal;
  }

  if (extraction.destination) {
    const location = resolveNamed(extraction.destination, snapshot.locations);
    proposal.destination = {
      spoken: extraction.destination,
      locationId: location?._id ?? null,
      name: location?.name ?? null,
    };
  }

  const questions: string[] = [];

  if (extraction.intent === 'check_out') {
    proposal.items = extraction.items.map((m) => resolveForCheckOut(m.spoken, m.quantity, snapshot.items));
    if (proposal.items.length === 0) questions.push('Which item do you want to take?');

    if (extraction.borrower) {
      const user = resolveNamed(extraction.borrower, snapshot.users);
      if (user?._id !== snapshot.viewer._id) {
        proposal.borrower = { spoken: extraction.borrower, userId: user?._id ?? null, name: user?.name ?? null };
        if (!user) questions.push(`I couldn't match "${extraction.borrower}" to a group member. Who is borrowing?`);
      }
    }

    proposal.dueAt = dueAtMs ?? snapshot.now + defaultLoanMs;
    proposal.dueIsDefault = dueAtMs === null;
  } else {
    if (extraction.allMine) {
      const mine = snapshot.items.filter((item) => item.holderId === snapshot.viewer._id && item.loanId !== null);
      proposal.items = mine.map((item) => resolveForCheckIn(item.assetTag, 1, snapshot.items, snapshot.viewer._id));
      if (mine.length === 0) questions.push('You have nothing on loan.');
    } else {
      proposal.items = extraction.items.map((m) =>
        resolveForCheckIn(m.spoken, m.quantity, snapshot.items, snapshot.viewer._id),
      );
      if (proposal.items.length === 0) questions.push('Which item are you bringing back?');
    }
  }

  // The same item named twice ("the Orin and the Jetson Orin") counts once.
  const seen = new Set<string>();
  for (const mention of proposal.items) {
    mention.resolvedItemIds = mention.resolvedItemIds.filter((id) => !seen.has(id) && seen.add(id));
  }
  proposal.items = proposal.items.filter((mention) => mention.needsClarification || mention.resolvedItemIds.length > 0);

  const notes = proposal.items.filter((m) => m.needsClarification && m.note).map((m) => m.note as string);
  proposal.clarificationQuestion = [...notes, ...questions][0] ?? null;
  proposal.confidence = proposal.clarificationQuestion ? 0.5 : 0.9;
  return proposal;
}

// ---------------------------------------------------------------------------
// Rule-based fallback. Used when no LLM key is configured or the agent call
// fails, so typed and spoken commands keep working. It handles the common
// phrasings; the Mastra agent handles everything else.
// ---------------------------------------------------------------------------

const NUMBERS: Record<string, number> = {
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  couple: 2,
  both: 2,
};
// Words from item names that are too generic to identify an item alone.
const NAME_STOPWORDS = new Set([
  'developer',
  'development',
  'kit',
  'unit',
  'camera',
  'sensor',
  'board',
  'portable',
  'usb',
  'positioning',
  'array',
  'mounting',
  'intel',
  'nvidia',
]);

const CHECK_IN =
  /\b(bring(ing)? (it |them )?back|brought back|return(ing|ed)?|check(ing)? in|giving back|put(ting)? back|dropp(ing|ed) off)\b/;
const CHECK_OUT =
  /\b(tak(e|ing)|took|borrow(ing|ed)?|check(ing)? out|grab(bing|bed)?|need(ing)?|using|pick(ing|ed)? up)\b/;
const QUESTION = /^(who|whos|where|wheres|what|whats|which|when|how many|is anyone|does anyone|do we|is the|are the)\b/;

/** Finds item mentions by scanning for known names, aliases and asset tags, longest first. */
export function scanItems(text: string, items: ItemInfo[]): { spoken: string; quantity: number }[] {
  const known = new Set<string>();
  for (const item of items) {
    if (item.status === 'retired') continue;
    for (const name of [item.name, item.assetTag, ...item.aliases]) known.add(tokens(name).join(' '));
    for (const token of tokens(item.name)) {
      if (token.length >= 3 && !NAME_STOPWORDS.has(token) && !/^\d+$/.test(token)) known.add(token);
    }
  }
  known.delete('');

  const words = tokens(text);
  // Runs of adjacent matches: "ouster" + "lidar" is one item, not two.
  const runs: { phrases: string[]; quantity: number }[] = [];
  let previousEnd = -1;
  for (let i = 0; i < words.length;) {
    let matched = 0;
    for (let length = Math.min(6, words.length - i); length >= 1; length--) {
      if (known.has(words.slice(i, i + length).join(' '))) {
        matched = length;
        break;
      }
    }
    if (matched === 0) {
      i += 1;
      continue;
    }
    const phrase = words.slice(i, i + matched).join(' ');
    if (previousEnd === i && runs.length > 0) {
      runs[runs.length - 1].phrases.push(phrase);
    } else {
      const before = words[i - 1] ?? '';
      const quantity = NUMBERS[before] ?? (/^[1-9]$/.test(before) ? Number(before) : 1);
      runs.push({ phrases: [phrase], quantity });
    }
    i += matched;
    previousEnd = i;
  }

  return runs.flatMap((run) => {
    const joined = run.phrases.join(' ');
    if (run.phrases.length === 1 || matchItems(joined, items).length > 0) {
      return [{ spoken: joined, quantity: run.quantity }];
    }
    return run.phrases.map((spoken) => ({ spoken, quantity: 1 }));
  });
}

/** The one known name that appears in the text, trying the longest phrases first. */
function scanNamed<T extends Named>(text: string, things: T[], minScore = 1): T | null {
  const words = tokens(text);
  for (let length = Math.min(5, words.length); length >= 1; length--) {
    for (let i = 0; i + length <= words.length; i++) {
      const phrase = words.slice(i, i + length).join(' ');
      const hits = bestMatches(phrase, things, (thing) => [thing.name, ...(thing.aliases ?? [])]);
      if (hits.length === 1 && hits[0].score >= minScore) return hits[0].thing;
    }
  }
  return null;
}

function scanDue(text: string, now: number): { epoch: number; phrase: string } | null {
  const lower = text.toLowerCase();

  const span =
    /\b(?:for|in)\s+(\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten|a couple of)\s+(day|week)s?\b/.exec(
      lower,
    );
  if (span) {
    const word = span[1];
    const count = /^\d+$/.test(word)
      ? Number(word)
      : word === 'a' || word === 'an' || word === 'one'
        ? 1
        : (NUMBERS[word.replace('a couple of', 'couple')] ?? 1);
    return { epoch: daysFromNow(now, count * (span[2] === 'week' ? 7 : 1)), phrase: span[0] };
  }
  const weekday = new RegExp(`\\b(?:(?:until|till|by|back|on|next|this)\\s+)*(${WEEKDAYS.join('|')})\\b`).exec(lower);
  if (weekday) {
    const today = amsterdamParts(now).weekday;
    const ahead = (WEEKDAYS.indexOf(weekday[1]) - today + 7) % 7 || 7;
    return { epoch: daysFromNow(now, ahead), phrase: weekday[0] };
  }
  if (/\btomorrow\b/.test(lower)) return { epoch: daysFromNow(now, 1), phrase: 'tomorrow' };
  if (/\bnext week\b/.test(lower)) return { epoch: daysFromNow(now, 7), phrase: 'next week' };
  if (/\bend of (the )?week\b/.test(lower)) {
    const ahead = (5 - amsterdamParts(now).weekday + 7) % 7 || 7;
    return { epoch: daysFromNow(now, ahead), phrase: 'end of the week' };
  }
  const today = /\b(today|tonight|end of (the )?day)\b/.exec(lower);
  if (today) {
    const epoch = daysFromNow(now, 0);
    return epoch > now ? { epoch, phrase: today[0] } : null;
  }
  return null;
}

export function ruleExtract(text: string, snapshot: Snapshot): Extraction {
  const lower = text.toLowerCase().replace(/[’']/g, '').trim();
  const extraction: Extraction = {
    intent: 'unknown',
    items: [],
    allMine: false,
    borrower: null,
    destination: null,
    dueAt: null,
    dueText: null,
    queryAnswer: null,
  };

  if (QUESTION.test(lower)) {
    extraction.intent = 'query';
    extraction.queryAnswer = answerQuery(text, snapshot);
    return extraction;
  }
  if (CHECK_IN.test(lower)) extraction.intent = 'check_in';
  else if (CHECK_OUT.test(lower)) extraction.intent = 'check_out';
  else return extraction;

  extraction.items = scanItems(text, snapshot.items);
  extraction.allMine =
    extraction.intent === 'check_in' &&
    /\b(everything|all (of )?(my|the) (stuff|things|items|gear|loans)|all of it)\b/.test(lower);
  extraction.destination = scanNamed(text, snapshot.locations)?.name ?? null;

  if (extraction.intent === 'check_out') {
    const due = scanDue(text, snapshot.now);
    if (due) {
      extraction.dueAt = new Date(due.epoch).toISOString();
      extraction.dueText = due.phrase;
    }
    const others = snapshot.users.filter((user) => user._id !== snapshot.viewer._id);
    // 0.85: a first name alone is enough when it matches exactly one member.
    extraction.borrower = scanNamed(text, others, 0.85)?.name ?? null;
  }
  return extraction;
}

const label = (item: ItemInfo) => `${item.name} (${item.assetTag})`;

function whereIs(item: ItemInfo, now: number): string {
  if (item.status === 'on_loan') {
    const due =
      item.dueAt === null
        ? ''
        : item.dueAt < now
          ? `, overdue since ${formatDue(item.dueAt)}`
          : `, due ${formatDue(item.dueAt)}`;
    return `${label(item)} is with ${item.holder ?? 'someone'}${item.location ? ` at ${item.location}` : ''}${due}.`;
  }
  if (item.status === 'available') return `${label(item)} is available${item.location ? ` at ${item.location}` : ''}.`;
  return `${label(item)} is in ${item.status}.`;
}

/** Answers the common questions from the snapshot: who has X, where is X, what is overdue, what do I have. */
export function answerQuery(text: string, snapshot: Snapshot): string {
  const lower = text.toLowerCase();
  const onLoan = snapshot.items.filter((item) => item.status === 'on_loan');

  if (/\b(overdue|late)\b/.test(lower)) {
    const overdue = onLoan.filter((item) => item.dueAt !== null && item.dueAt < snapshot.now);
    if (overdue.length === 0) return 'Nothing is overdue.';
    return overdue
      .map((item) => {
        const days = Math.max(1, Math.round((snapshot.now - (item.dueAt as number)) / 86_400_000));
        return `${label(item)} with ${item.holder ?? 'someone'}, ${days} day${days === 1 ? '' : 's'} overdue.`;
      })
      .join(' ');
  }
  if (/\b(do|did) i (have|borrow)|\bmy loans\b|\bi borrowed\b/.test(lower)) {
    const mine = onLoan.filter((item) => item.holderId === snapshot.viewer._id);
    if (mine.length === 0) return 'You have nothing on loan.';
    return `You have: ${mine.map((item) => `${label(item)}${item.dueAt ? `, due ${formatDue(item.dueAt)}` : ''}`).join('; ')}.`;
  }
  if (/\bavailable\b/.test(lower) && scanItems(text, snapshot.items).length === 0) {
    const available = snapshot.items.filter((item) => item.status === 'available').length;
    return `${available} of ${snapshot.items.length} items are available.`;
  }

  const mentions = scanItems(text, snapshot.items);
  if (mentions.length === 0) return "I couldn't find that in the inventory. Try asking about an item by name.";
  return mentions
    .flatMap((mention) => matchItems(mention.spoken, snapshot.items).map(({ item }) => whereIs(item, snapshot.now)))
    .join(' ');
}
