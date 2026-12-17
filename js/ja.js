// Japanisch-Helfer: Furigana-Parser, Kana↔Romaji, Normalisierung.
// Markup: {漢字|かんじ} → Ruby. {は|わ} → Kana mit anderer Aussprache, ohne Ruby.

const KANJI = /[㐀-䶿一-鿿々〆ヶ]/;
const FURI = /\{([^|{}]+)\|([^{}]+)\}/g;

/** Zerlegt Markup in Tokens: {b: Anzeige, r: Lesung (Kana), ruby: bool} */
export function parse(text) {
  const out = [];
  let last = 0;
  for (const m of text.matchAll(FURI)) {
    if (m.index > last) out.push(plain(text.slice(last, m.index)));
    out.push({ b: m[1], r: m[2], ruby: KANJI.test(m[1]) });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(plain(text.slice(last)));
  return out;
}
const plain = (s) => ({ b: s, r: s, ruby: false });

/** Anzeigetext ohne Markup */
export const surface = (text) => parse(text).map((t) => t.b).join('');
/** Lesung komplett in Kana (Katakana bleibt Katakana) */
export const reading = (text) => parse(text).map((t) => t.r).join('');

export const kata2hira = (s) => s.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
export const hira2kata = (s) => s.replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60));

/** Für den Sprechvergleich: NFKC, Katakana → Hiragana, ohne Satzzeichen/Leerzeichen */
export function normalize(s) {
  return kata2hira(s.normalize('NFKC'))
    .replace(/[\s　.,!?;:'"()\[\]{}\-、。，．！？「」『』（）〜~…・]/g, '')
    .toLowerCase();
}

const R = {
  あ:'a',い:'i',う:'u',え:'e',お:'o', か:'ka',き:'ki',く:'ku',け:'ke',こ:'ko',
  さ:'sa',し:'shi',す:'su',せ:'se',そ:'so', た:'ta',ち:'chi',つ:'tsu',て:'te',と:'to',
  な:'na',に:'ni',ぬ:'nu',ね:'ne',の:'no', は:'ha',ひ:'hi',ふ:'fu',へ:'he',ほ:'ho',
  ま:'ma',み:'mi',む:'mu',め:'me',も:'mo', や:'ya',ゆ:'yu',よ:'yo',
  ら:'ra',り:'ri',る:'ru',れ:'re',ろ:'ro', わ:'wa',を:'o',ん:'n',
  が:'ga',ぎ:'gi',ぐ:'gu',げ:'ge',ご:'go', ざ:'za',じ:'ji',ず:'zu',ぜ:'ze',ぞ:'zo',
  だ:'da',ぢ:'ji',づ:'zu',で:'de',ど:'do', ば:'ba',び:'bi',ぶ:'bu',べ:'be',ぼ:'bo',
  ぱ:'pa',ぴ:'pi',ぷ:'pu',ぺ:'pe',ぽ:'po', ゔ:'vu',
  ぁ:'a',ぃ:'i',ぅ:'u',ぇ:'e',ぉ:'o',
};
const DIGRAPH = { ゃ: 'a', ゅ: 'u', ょ: 'o' };
const SPECIAL = { しぇ:'she',じぇ:'je',ちぇ:'che',ふぁ:'fa',ふぃ:'fi',ふぇ:'fe',ふぉ:'fo',てぃ:'ti',でぃ:'di',うぃ:'wi',うぇ:'we',うぉ:'wo',ゔぁ:'va',ゔぃ:'vi',ゔぇ:'ve',ゔぉ:'vo' };
const MACRON = { a: 'ā', u: 'ū', e: 'ē', o: 'ō' };

/** Kana (Hiragana/Katakana) → Hepburn mit Makron. ー und doppelte Vokale (oo, ou, uu, aa, ee) → Makron. */
export function toRomaji(kana) {
  const s = kata2hira(kana.normalize('NFKC'));
  let out = '';
  let geminate = false;
  let afterN = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === 'っ') { geminate = true; continue; }
    if (c === 'ー') { out = lengthen(out); afterN = false; continue; }
    let syl = SPECIAL[s.slice(i, i + 2)];
    if (syl) i++;
    else if (R[c] && DIGRAPH[s[i + 1]]) {
      const base = R[c], v = DIGRAPH[s[i + 1]];
      syl = /^(shi|chi|ji)$/.test(base) ? base.slice(0, -1) + v : base.slice(0, -1) + 'y' + v;
      i++;
    } else if (R[c]) syl = R[c];
    else { out += c; geminate = false; afterN = false; continue; }
    if (geminate) { syl = (syl.startsWith('ch') ? 't' : syl[0]) + syl; geminate = false; }
    if (afterN && /^[aiueoy]/.test(syl)) out += "'";
    afterN = c === 'ん';
    const prev = out.slice(-1);
    if (syl.length === 1 && 'aiueo'.includes(syl) && !afterN) {
      const long = (prev === 'o' && (syl === 'o' || syl === 'u')) || (prev === syl && 'aue'.includes(syl));
      if (long) { out = lengthen(out); continue; }
    }
    out += syl;
  }
  return out;
}
function lengthen(out) {
  const m = out.match(/([aueo])$/);
  return m ? out.slice(0, -1) + MACRON[m[1]] : out.endsWith('i') ? out.slice(0, -1) + 'ī' : out;
}

/** Romaji für ein Markup-Stück (nutzt die Lesung, also auch {は|わ} → wa).
 *  Partikel-Tokens wie {は|わ} bekommen Leerzeichen, Satzzeichen werden westlich. */
const PUNCT = { '。': '. ', '、': ', ', '？': '? ', '！': '! ', '「': '"', '」': '"', '・': ' ', '　': ' ' };
export function romajiOf(text) {
  const kana = parse(text).map((t) => (!t.ruby && t.b !== t.r ? ` ${t.r} ` : t.r)).join('');
  return toRomaji(kana)
    .replace(/[。、？！「」・　]/g, (c) => PUNCT[c])
    .replace(/\s+([.,?!])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

export const isKanji = (c) => KANJI.test(c);

/** Markup → DOM-Fragment mit <ruby>. Kein innerHTML. isKnown(b) → true: Ruby weglassen. */
export function toNodes(text, isKnown) {
  const frag = document.createDocumentFragment();
  for (const t of parse(text)) {
    if (t.ruby && !(isKnown && isKnown(t.b))) {
      const ru = document.createElement('ruby');
      ru.append(t.b);
      const rt = document.createElement('rt');
      rt.textContent = t.r;
      ru.append(rt);
      frag.append(ru);
    } else frag.append(t.b);
  }
  return frag;
}
