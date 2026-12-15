import type { SupabaseClient } from '@supabase/supabase-js';

import type { Database } from '$lib/server/database.types';
import { fetchSupabasePages } from '$lib/server/pagination';
import { buildSortKey } from '$lib/server/sort-keys';
import { supabaseAdmin, supabasePublic } from '$lib/server/supabase';
import { type Song, type SongLanguage, type SongStatus } from '$lib/types';

type SongRow = Pick<
  Database['public']['Tables']['songs']['Row'],
  'id' | 'title' | 'artist' | 'language' | 'status' | 'tags' | 'is_public' | 'translation' | 'created_at'
>;

const NEW_SONG_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

const sortStrings = (values: Iterable<string>) => Array.from(new Set(values)).sort((a, b) => a.localeCompare(b));

// 小语种歌曲保持原名：日语 / 其他语言的歌不显示、也不保存译名。
const isMinorLanguage = (language: SongLanguage) => language === '日语' || language === '其他';
const normalizeTranslation = (language: SongLanguage, translation: string) =>
  isMinorLanguage(language) ? '' : translation.trim();

const mapSongRow = (row: SongRow): Song => ({
  id: row.id,
  title: row.title,
  artist: row.artist,
  language: row.language,
  status: row.status,
  tags: row.tags,
  isPublic: row.is_public,
  translation: normalizeTranslation(row.language, row.translation),
  isNew: Date.now() - new Date(row.created_at).getTime() <= NEW_SONG_WINDOW_MS,
  createdAt: row.created_at,
  titleSortKey: buildSortKey(row.title),
  artistSortKey: buildSortKey(row.artist)
});

const fetchSongs = async (supabase: SupabaseClient<Database>, isPublic?: boolean): Promise<Song[]> => {
  const rows = await fetchSupabasePages<SongRow>((from, to) => {
    let query = supabase
      .from('songs')
      .select('id, title, artist, language, status, tags, is_public, translation, created_at')
      .order('title', { ascending: true })
      .order('id', { ascending: true })
      .range(from, to);

    if (isPublic !== undefined) {
      query = query.eq('is_public', isPublic);
    }

    return query;
  });

  return rows.map(mapSongRow);
};

export const listPublicSongs = () => fetchSongs(supabasePublic, true);

export const listSongs = () => fetchSongs(supabaseAdmin);

export const saveSong = async ({
  id,
  title,
  artist,
  language,
  status,
  tags,
  translation,
  isPublic
}: {
  id?: string;
  title: string;
  artist: string;
  language: SongLanguage;
  status: SongStatus;
  tags: string[];
  translation: string;
  isPublic: boolean;
}) => {
  const row = {
    title,
    artist,
    language,
    status,
    tags: sortStrings(tags),
    translation: normalizeTranslation(language, translation),
    is_public: isPublic
  };

  const { error } = id
    ? await supabaseAdmin.from('songs').update(row).eq('id', id)
    : await supabaseAdmin.from('songs').insert(row);

  if (error) {
    throw error;
  }
};

export const deleteSong = async (id: string) => {
  const { error } = await supabaseAdmin.from('songs').delete().eq('id', id);

  if (error) {
    throw error;
  }
};

export const bulkDeleteSongs = async (ids: string[]) => {
  const { error, count } = await supabaseAdmin.from('songs').delete({ count: 'exact' }).in('id', ids);

  if (error) {
    throw error;
  }

  return count!;
};

export const bulkSetSongsPublic = async (ids: string[], isPublic: boolean) => {
  const { error, count } = await supabaseAdmin
    .from('songs')
    .update({ is_public: isPublic }, { count: 'exact' })
    .in('id', ids);

  if (error) {
    throw error;
  }

  return count!;
};

export const importSongs = async (
  songs: Array<{
    title: string;
    artist: string;
    language: SongLanguage;
    status: SongStatus;
    tags: string[];
    isPublic: boolean;
  }>
) => {
  const { error } = await supabaseAdmin.from('songs').insert(
    songs.map((song) => ({
      title: song.title,
      artist: song.artist,
      language: song.language,
      status: song.status,
      tags: sortStrings(song.tags),
      is_public: song.isPublic
    }))
  );

  if (error) {
    throw error;
  }

  return songs.length;
};

export const collectTags = (songs: Song[]) => sortStrings(songs.flatMap((song) => song.tags));
