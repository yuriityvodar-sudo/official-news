// The languages news articles are translated into (#46), and what the prompt
// and the answer check need to know about each one.
import type { Language } from "./prompt";
import { ENGLISH, GERMAN, SPANISH, except } from "./words";

/** The languages news articles are translated into, besides English. */
export const LANGS = ["uk", "ru", "es", "de"] as const;
export type Lang = (typeof LANGS)[number];

/** Whether `value` is one of LANGS. */
export const isLang = (value: string): value is Lang => (LANGS as readonly string[]).includes(value);

const LATIN = /\p{Script=Latin}/u;

/**
 * Letters and words one of Ukrainian and Russian has and the other does not:
 * in a field of the one, a sign of the other. A word ending in "*" stands for
 * every word it begins. The translator's check reads them as one regex
 * (`foreign`); the stories' headlines check reads them without one (#230).
 */
export const OTHER_LETTERS = { uk: "ыэъё", ru: "іїєґ" } as const;
export const OTHER_WORDS = {
  // Russian words Ukrainian does not have.
  uk: ["и", "что", "его", "как", "также", "будет", "будут", "котор*", "или", "из", "она", "они", "был", "была", "было", "были", "правительств*"],
  // Ukrainian words Russian does not have.
  ru: ["що", "це", "щодо", "також", "буде", "будуть", "й", "який", "яка", "яке", "якого", "яких", "якому", "або", "але", "його", "вона", "вони", "був", "була", "було", "були", "цей", "ця", "цього", "уряд", "уряду", "урядом", "тепер"],
} as const;

const otherLanguage = (lang: keyof typeof OTHER_WORDS) =>
  new RegExp(`[${OTHER_LETTERS[lang]}]|(?<!\\p{L})(?:${OTHER_WORDS[lang].map((w) => (w.endsWith("*") ? `${w.slice(0, -1)}\\p{L}*` : w)).join("|")})(?!\\p{L})`, "iu");

/** What the prompt and the answer check need for each language in LANGS. */
export const LANGUAGES: Record<Lang, Language> = {
  uk: {
    name: "Ukrainian",
    letters: /\p{Script=Cyrillic}/u,
    own: /[іїєґ]/iu,
    foreign: otherLanguage("uk"),
    numbers: {
      decimalComma: true,
      months: ["січня", "лютого", "березня", "квітня", "травня", "червня", "липня", "серпня", "вересня", "жовтня", "листопада", "грудня"],
      scales: [["мільйон\\p{L}*|млн", 6], ["мільярд\\p{L}*|млрд", 9], ["трильйон\\p{L}*|трлн", 12]],
    },
  },
  ru: {
    name: "Russian",
    letters: /\p{Script=Cyrillic}/u,
    foreign: otherLanguage("ru"),
    numbers: {
      decimalComma: true,
      months: ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"],
      scales: [["миллион\\p{L}*|млн", 6], ["миллиард\\p{L}*|млрд", 9], ["триллион\\p{L}*|трлн", 12]],
    },
  },
  // Spanish and German use the English letters, so their check counts function
  // words (words.ts) instead of letters: English or the other language must not
  // outnumber the language's own in any sentence.
  es: {
    name: "Spanish",
    letters: LATIN,
    // "bis" is also Spanish: "artículo 5 bis".
    stopWords: { own: SPANISH, english: ENGLISH, other: except(GERMAN, "bis") },
    numbers: {
      decimalComma: true,
      thousandsDot: true,
      months: ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"],
      // "mil millones" is a billion; a "billón" is a million millions.
      scales: [["millón|millones", 6], ["mil millones", 9], ["billón|billones", 12]],
      scaleExample: "1.2 billion = 1.200 millones or 1,2 mil millones; 1.2 trillion = 1,2 billones",
    },
  },
  de: {
    name: "German",
    letters: LATIN,
    // "los" and "her" are also German: "geht los", "lange her".
    stopWords: { own: GERMAN, english: except(ENGLISH, "her"), other: except(SPANISH, "los") },
    numbers: {
      decimalComma: true,
      thousandsDot: true,
      months: ["januar", "februar", "märz", "april", "mai", "juni", "juli", "august", "september", "oktober", "november", "dezember"],
      // A German "Billion" is a million millions.
      scales: [["millionen|million|mio\\.", 6], ["milliarden|milliarde|mrd\\.", 9], ["billionen|billion", 12]],
      scaleExample: "1.2 billion = 1,2 Milliarden; 1.2 trillion = 1,2 Billionen",
    },
  },
};
