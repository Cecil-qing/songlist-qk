import { songLanguageOptions, type Song, type SongLanguage, type SongSort } from '$lib/types';

/**
 * Case-insensitive fuzzy match across title, artist, translation and tags.
 * Empty keyword always matches.
 */
export const matchesSongKeyword = (song: Song, keyword: string): boolean => {
  const kw = keyword.trim().toLowerCase();
  if (!kw) return true;
  return [song.title, song.artist, song.translation, ...song.tags].some((v) => v.toLowerCase().includes(kw));
};

const textCollator = new Intl.Collator('zh-Hans-CN', { sensitivity: 'base', numeric: true });

// 中文 → 英语 → 日语 → 其他
const songLanguageRank: Record<SongLanguage, number> = Object.fromEntries(
  songLanguageOptions.map((language, index) => [language, index])
) as Record<SongLanguage, number>;

// Sort keys are lowercase ASCII (plus "~" for the tail bucket), so a plain
// code-point comparison keeps "~" after a–z. localeCompare would ignore "~",
// putting kana/digit titles at the top instead of the end.
const compareKeys = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const compareTitle = (a: Song, b: Song): number => {
  const keyCompare = compareKeys(a.titleSortKey || '~', b.titleSortKey || '~');
  if (keyCompare !== 0) return keyCompare;
  return textCollator.compare(a.title, b.title) || a.id.localeCompare(b.id);
};

const compareArtist = (a: Song, b: Song, direction: 1 | -1): number => {
  const aEmpty = a.artist.trim() === '';
  const bEmpty = b.artist.trim() === '';
  // Songs without an artist always go last, whichever direction is active.
  if (aEmpty !== bEmpty) return aEmpty ? 1 : -1;

  if (!aEmpty) {
    const keyCompare = compareKeys(a.artistSortKey, b.artistSortKey) * direction;
    if (keyCompare !== 0) return keyCompare;
    const rawCompare = textCollator.compare(a.artist, b.artist) * direction;
    if (rawCompare !== 0) return rawCompare;
  }

  return compareTitle(a, b);
};

/**
 * Sort the already-filtered song list.
 * - title: pinyin initial A→Z / Z→A (Latin titles interleave)
 * - artist: artist pinyin/letter; songs without an artist go last
 * - language: 中文 → 英语 → 日语 → 其他, reversed for desc
 * - newest / oldest: added time (created_at)
 * Ties fall back to title order.
 */
export const sortSongs = (songs: Song[], sort: SongSort): Song[] => {
  const list = [...songs];

  switch (sort) {
    case 'title-asc':
      return list.sort(compareTitle);
    case 'title-desc':
      return list.sort((a, b) => -compareTitle(a, b));
    case 'artist-asc':
      return list.sort((a, b) => compareArtist(a, b, 1));
    case 'artist-desc':
      return list.sort((a, b) => compareArtist(a, b, -1));
    case 'language-asc':
      return list.sort(
        (a, b) => songLanguageRank[a.language] - songLanguageRank[b.language] || compareTitle(a, b)
      );
    case 'language-desc':
      return list.sort(
        (a, b) => songLanguageRank[b.language] - songLanguageRank[a.language] || compareTitle(a, b)
      );
    case 'newest':
      return list.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || compareTitle(a, b));
    case 'oldest':
      return list.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || compareTitle(a, b));
  }
};
