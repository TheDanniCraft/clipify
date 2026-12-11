/** Understood everywhere. The first ones win a tie. */
const EVERYWHERE = ["noob", "n00b", "bot", "noobs", "skill issue"];

/**
 * What chat calls a streamer who misses, by the language Twitch saves with the clip. They only count
 * in their own language, because "manco" is a bad player in Spanish and just "not even" in Italian.
 * Friendly teasing only: nothing vulgar and no slurs.
 */
const BY_LANGUAGE: Record<string, string[]> = {
	ar: ["نوب", "فاشل"],
	bg: ["нуб", "нубче"],
	ca: ["manco", "tonto"],
	cs: ["lama", "noobík", "jouda"],
	da: ["klovn", "klodsmajor"],
	de: ["depp", "lappen", "dumm", "dulli", "trottel"],
	el: ["νουμπ", "άμπαλος", "άσχετος"],
	es: ["manco", "manca", "mancos", "tonto", "malísimo"],
	fi: ["nuubi", "surkea"],
	fr: ["boulet", "naze", "trop nul", "nullos"],
	hi: ["अनाड़ी"],
	hu: ["béna", "balfék"],
	id: ["cupu"],
	it: ["nabbo", "niubbo", "scarso", "scarsa"],
	ja: ["下手", "ヘタクソ", "へたくそ", "雑魚", "ポンコツ"],
	ko: ["허접", "초보", "뉴비"],
	ms: ["cupu"],
	nl: ["sukkel", "prutser", "kneus", "kluns"],
	no: ["klovn", "kløne"],
	pl: ["lamus", "cienias", "leszcz", "noobek"],
	pt: ["bagre", "burro", "ruim"],
	ro: ["varză", "începător"],
	ru: ["нуб", "нубик", "криворукий"],
	sk: ["lama", "noobík"],
	sv: ["klant", "klåpare"],
	th: ["กาก", "ไก่อ่อน", "นูบ"],
	tl: ["bano"],
	tr: ["çaylak", "acemi", "ezik"],
	uk: ["нуб", "нубик", "криворукий"],
	vi: ["gà mờ", "gà"],
	zh: ["菜鸟", "菜鳥", "菜鸡", "菜雞", "太菜"],
};

/** These are written without spaces or glue endings to a word, so there is no word border to look for. */
const isGlued = (word: string) => /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}]/u.test(word);

export function mentions(title: string, name: string) {
	const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	return new RegExp(isGlued(name) ? escaped : `(^|[^\\p{L}\\p{M}\\p{N}_])${escaped}($|[^\\p{L}\\p{M}\\p{N}_])`, "iu").test(title);
}

/** Twitch also sends codes with a region, such as "zh-hk". */
export function teasingWord(title: string, language: string | null) {
	// A capital Turkish İ has no lower case partner for the search.
	const text = title.normalize("NFC").replaceAll("İ", "i");
	return [...EVERYWHERE, ...(BY_LANGUAGE[(language ?? "").toLowerCase().split("-")[0]] ?? [])].find((word) => mentions(text, word)) ?? null;
}

/** Lower comes first when two words are equally common. */
export const teasingRank = (word: string) => (EVERYWHERE.includes(word) ? EVERYWHERE.indexOf(word) : EVERYWHERE.length);
