/**
 * Understood everywhere. The first ones win a tie. Forms of one word count together: "|" splits them,
 * and the first one is named on the card.
 */
const EVERYWHERE = ["noob|n00b|noobs", "bot", "skill issue", "whiff|whiffs|whiffed|whiffing"];

/**
 * What chat calls a streamer who misses, by the language Twitch saves with the clip. They only count
 * in their own language, because "manco" is a bad player in Spanish and just "not even" in Italian.
 * Friendly teasing only: nothing vulgar and no slurs. The English, German, French and Russian words
 * were checked against real clip titles. Words that mostly mean something else there are left out,
 * such as "trash", "potato", "bad", "blind" and the German "Anfänger" or "dummer" ("dummer Zufall").
 */
const BY_LANGUAGE: Record<string, string[]> = {
	ar: ["نوب", "فاشل"],
	bg: ["нуб|нубче"],
	ca: ["manco", "tonto"],
	cs: ["lama", "noobík", "jouda"],
	da: ["klovn", "klodsmajor"],
	de: ["depp", "lappen", "dumm", "dulli", "trottel", "fail", "lost", "versagt", "doof", "blöd", "idiot", "clown", "peinlich"],
	el: ["νουμπ", "άμπαλος", "άσχετος"],
	en: ["fail|fails|failed", "stupid", "dumb", "idiot|idiots", "clown", "loser|losers", "bozo", "clumsy"],
	es: ["manco|manca|mancos", "tonto", "malísimo"],
	fi: ["nuubi", "surkea"],
	fr: ["fail", "raté", "boulet", "naze", "trop nul", "nullos"],
	hi: ["अनाड़ी"],
	hu: ["béna", "balfék"],
	id: ["cupu"],
	it: ["nabbo", "niubbo", "scarso|scarsa"],
	ja: ["下手|ヘタクソ|へたくそ", "雑魚", "ポンコツ"],
	ko: ["허접"],
	ms: ["cupu"],
	nl: ["sukkel", "prutser", "kneus", "kluns"],
	no: ["klovn", "kløne"],
	pl: ["lamus", "cienias", "leszcz", "noobek"],
	pt: ["bagre", "burro", "ruim"],
	ro: ["varză"],
	ru: ["дурак", "позор", "нуб|нубик", "криворукий"],
	sk: ["lama", "noobík"],
	sv: ["klant", "klåpare"],
	th: ["กาก", "ไก่อ่อน", "นูบ"],
	tl: ["bano"],
	tr: ["çaylak", "acemi", "ezik"],
	uk: ["нуб|нубик", "криворукий"],
	vi: ["gà|gà mờ"],
	zh: ["菜鸟|菜鳥|菜鸡|菜雞|太菜"],
};

/** These are written without spaces or glue endings to a word, so there is no word border to look for. */
const isGlued = (word: string) => /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}]/u.test(word);

/** Looks for a whole word. Chat commands such as "!noob" do not count. */
export function mentions(title: string, name: string) {
	const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	return new RegExp(isGlued(name) ? escaped : `(^|[^\\p{L}\\p{M}\\p{N}_!])${escaped}($|[^\\p{L}\\p{M}\\p{N}_])`, "iu").test(title);
}

/** The word to name on the card, and the form that stands in the title. Twitch also sends codes with a region, such as "zh-hk". */
export function teasingWord(title: string, language: string | null) {
	// A capital Turkish İ has no lower case partner for the search.
	const text = title.normalize("NFC").replaceAll("İ", "i");
	for (const entry of [...EVERYWHERE, ...(BY_LANGUAGE[(language ?? "").toLowerCase().split("-")[0]] ?? [])]) {
		const forms = entry.split("|");
		const form = forms.find((candidate) => mentions(text, candidate));
		if (form) return { word: forms[0], form };
	}
	return null;
}

/** Lower comes first when two words are equally common. */
export function teasingRank(word: string) {
	const rank = EVERYWHERE.findIndex((entry) => entry.split("|")[0] === word);
	return rank < 0 ? EVERYWHERE.length : rank;
}
