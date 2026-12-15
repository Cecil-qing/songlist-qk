import { pinyin } from 'pinyin-pro';

const KANA_INITIAL: Record<string, string> = {
  あ: 'a', ぁ: 'a', い: 'i', ぃ: 'i', う: 'u', ぅ: 'u', え: 'e', ぇ: 'e', お: 'o', ぉ: 'o',
  か: 'k', き: 'k', く: 'k', け: 'k', こ: 'k',
  が: 'g', ぎ: 'g', ぐ: 'g', げ: 'g', ご: 'g',
  さ: 's', し: 's', す: 's', せ: 's', そ: 's',
  ざ: 'z', じ: 'z', ず: 'z', ぜ: 'z', ぞ: 'z',
  た: 't', ち: 't', つ: 't', て: 't', と: 't', っ: 't',
  だ: 'd', ぢ: 'd', づ: 'd', で: 'd', ど: 'd',
  な: 'n', に: 'n', ぬ: 'n', ね: 'n', の: 'n', ん: 'n',
  は: 'h', ひ: 'h', ふ: 'h', へ: 'h', ほ: 'h',
  ば: 'b', び: 'b', ぶ: 'b', べ: 'b', ぼ: 'b',
  ぱ: 'p', ぴ: 'p', ぷ: 'p', ぺ: 'p', ぽ: 'p',
  ま: 'm', み: 'm', む: 'm', め: 'm', も: 'm',
  や: 'y', ゃ: 'y', ゆ: 'y', ゅ: 'y', よ: 'y', ょ: 'y',
  ら: 'r', り: 'r', る: 'r', れ: 'r', ろ: 'r',
  わ: 'w', を: 'w', ゔ: 'b'
};

const KANA_PATTERN = /[\u3040-\u30ff]/;

const kanaInitialOf = (char: string): string => {
  const codePoint = char.codePointAt(0);
  if (codePoint === undefined) {
    return '';
  }

  // Katakana (ァ-ヶ) → Hiragana (ぁ-ゖ) so the lookup only needs one table.
  const hiragana =
    codePoint >= 0x30a1 && codePoint <= 0x30f6
      ? String.fromCodePoint(codePoint - 0x60)
      : char;

  return KANA_INITIAL[hiragana] ?? '';
};

/**
 * Build a romanized, lowercase sort key so Chinese titles/artists sort by pinyin
 * initial (A→Z) and mix naturally with Latin names.
 * - "遇见" → "yu jian"
 * - "Honey Honey" → "honey honey"
 * - "《晴天》" → "qing tian"
 * - "ドラえもんのうた" → "d~ドラえもんのうた" (kana gets its romaji initial)
 * - "パプリカ" → "p~パプリカ"
 * - empty / punctuation-only / other scripts → "~" (sorted after A→Z)
 * - leading digits are pushed after A→Z with a "~ " prefix
 */
export const buildSortKey = (text: string): string => {
  const trimmed = text.trim();
  if (!trimmed) {
    return '';
  }

  const firstChar = [...trimmed].find((char) => /[\p{L}\p{N}]/u.test(char)) ?? '';

  if (firstChar && KANA_PATTERN.test(firstChar)) {
    const initial = kanaInitialOf(firstChar);
    return initial ? `${initial}~${trimmed.toLowerCase()}` : '~';
  }

  const key = pinyin(trimmed, { toneType: 'none', nonZh: 'consecutive' })
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

  if (!key) {
    return '~';
  }

  return /^[0-9]/.test(key) ? `~ ${key}` : key;
};
