import {useRef, useState} from 'react';
import {ArrowDown, ArrowUp, HardDriveDownload, Loader2, Play, Plus, Shuffle, Trash2, Upload} from 'lucide-react';
import {formatBytes} from '../lib/offlineAudio';
import {formatTime} from '../lib/youtube';
import type {HistoryEntry, Playlist, Track} from '../types';
import {TrackArtwork} from './TrackArtwork';

type LibraryTab = 'liked' | 'offline' | 'queue' | 'playlists' | 'recent';

interface LibraryViewProps {
  likedTracks: Track[];
  offlineTracks: Track[];
  isImportingOffline: boolean;
  queue: Track[];
  playlists: Playlist[];
  history: HistoryEntry[];
  currentTrackId: string | null;
  isPlaying: boolean;
  allKnownTracks: Map<string, Track>;
  onPlay: (track: Track, startSec?: number) => void;
  onPlayList: (tracks: Track[], shuffle?: boolean) => void;
  onToggleLike: (track: Track) => void;
  onImportOfflineFiles: (files: File[]) => void;
  onDeleteOfflineTrack: (trackId: string) => void;
  onRemoveFromQueue: (trackId: string) => void;
  onMoveQueueItem: (index: number, direction: -1 | 1) => void;
  onClearQueue: () => void;
  onCreatePlaylist: (name: string) => void;
  onDeletePlaylist: (id: string) => void;
  onAddTrackToPlaylist: (playlistId: string, trackId: string) => void;
  onRemoveTrackFromPlaylist: (playlistId: string, trackId: string) => void;
  onClearHistory: () => void;
}

export function LibraryView({
  likedTracks,
  offlineTracks,
  isImportingOffline,
  queue,
  playlists,
  history,
  currentTrackId,
  isPlaying,
  allKnownTracks,
  onPlay,
  onPlayList,
  onToggleLike,
  onImportOfflineFiles,
  onDeleteOfflineTrack,
  onRemoveFromQueue,
  onMoveQueueItem,
  onClearQueue,
  onCreatePlaylist,
  onDeletePlaylist,
  onAddTrackToPlaylist,
  onRemoveTrackFromPlaylist,
  onClearHistory,
}: LibraryViewProps) {
  const [tab, setTab] = useState<LibraryTab>('liked');
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleCreatePlaylist = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newPlaylistName.trim();
    if (!trimmed) return;
    onCreatePlaylist(trimmed);
    setNewPlaylistName('');
  };

  const totalOfflineBytes = offlineTracks.reduce((sum, t) => sum + (t.fileSize || 0), 0);

  const tabs: Array<{id: LibraryTab; label: string; count: number}> = [
    {id: 'liked', label: 'Liked', count: likedTracks.length},
    {id: 'offline', label: 'Offline', count: offlineTracks.length},
    {id: 'queue', label: 'Queue', count: queue.length},
    {id: 'playlists', label: 'Playlists', count: playlists.length},
    {id: 'recent', label: 'Recent', count: history.length},
  ];

  const activePlaylist = playlists.find((p) => p.id === selectedPlaylistId) || null;

  return (
    <section className="space-y-5 sm:space-y-6">
      <h1 className="font-display text-[28px] font-bold leading-none tracking-[-0.03em] text-[var(--qt-ink)] sm:text-[34px]">
        Library
      </h1>

      <div
        role="tablist"
        aria-label="Library sections"
        className="no-scrollbar -mx-4 flex items-center gap-2 overflow-x-auto px-4 sm:mx-0 sm:px-0"
      >
        {tabs.map((t) => {
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                setTab(t.id);
                setSelectedPlaylistId(null);
              }}
              className={`min-h-[36px] shrink-0 whitespace-nowrap rounded-full px-4 text-[13px] font-medium transition-all ${
                active ? 'qt-chip-active' : 'qt-chip'
              }`}
            >
              <span>{t.label}</span>
              <span className="font-mono-num ml-1.5 text-[11px] opacity-70">{t.count}</span>
            </button>
          );
        })}
      </div>

      {/* Liked tracks */}
      {tab === 'liked' && (
        <div className="space-y-4">
          {likedTracks.length > 0 && (
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => onPlayList(likedTracks, false)}
                className="qt-btn-primary inline-flex min-h-[42px] items-center gap-2 rounded-full px-5 text-xs font-semibold"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                <span>Play liked</span>
              </button>
              <button
                type="button"
                onClick={() => onPlayList(likedTracks, true)}
                className="qt-chip inline-flex min-h-[42px] items-center gap-2 rounded-full px-5 text-xs font-medium"
              >
                <Shuffle className="h-3.5 w-3.5" />
                <span>Shuffle</span>
              </button>
            </div>
          )}

          {likedTracks.length === 0 ? (
            <p className="py-16 text-center text-sm text-[var(--qt-muted)]">No liked tracks</p>
          ) : (
            <div className="divide-y divide-[var(--qt-border)]">
              {likedTracks.map((track) => (
                <div key={track.id} className="flex items-center gap-3 py-3 sm:gap-4">
                  <button
                    type="button"
                    onClick={() => onPlay(track)}
                    className="flex min-w-0 flex-1 items-center gap-3 text-left"
                  >
                    <TrackArtwork
                      trackId={track.id}
                      title={track.title}
                      thumbnail={track.thumbnail}
                      size="sm"
                      isCurrent={currentTrackId === track.id}
                      isPlaying={isPlaying}
                    />
                    <div className="min-w-0 flex-1">
                      <p
                        className={`truncate text-[14.5px] font-medium ${
                          currentTrackId === track.id
                            ? 'text-[var(--qt-accent)]'
                            : 'text-[var(--qt-ink)]'
                        }`}
                      >
                        {track.title}
                      </p>
                      <p className="mt-0.5 truncate text-xs text-[var(--qt-muted)]">
                        {track.artist}
                        {track.duration ? ` · ${track.duration}` : ''}
                      </p>
                    </div>
                  </button>

                  {playlists.length > 0 && (
                    <select
                      aria-label={`Add ${track.title} to playlist`}
                      defaultValue=""
                      onChange={(e) => {
                        if (e.target.value) {
                          onAddTrackToPlaylist(e.target.value, track.id);
                          e.target.value = '';
                        }
                      }}
                      className="hidden h-9 max-w-[140px] rounded-lg border border-[var(--qt-border-strong)] bg-[var(--qt-surface)] px-2 text-xs text-[var(--qt-ink)] sm:block"
                    >
                      <option value="" disabled>
                        + Playlist
                      </option>
                      {playlists.map((pl) => (
                        <option key={pl.id} value={pl.id}>
                          {pl.name}
                        </option>
                      ))}
                    </select>
                  )}

                  <button
                    type="button"
                    onClick={() => onToggleLike(track)}
                    aria-label={`Remove ${track.title}`}
                    className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg text-[var(--qt-muted)] hover:bg-[var(--qt-surface-alt)] hover:text-[var(--qt-accent)]"
                  >
                    <Trash2 className="h-4 w-4" strokeWidth={1.75} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Offline audio files (stored locally in IndexedDB) */}
      {tab === 'offline' && (
        <div className="space-y-4">
          <input
            ref={fileInputRef}
            type="file"
            accept="audio/*,.mp3,.m4a,.wav,.flac,.ogg,.aac,.opus,.webm"
            multiple
            className="hidden"
            onChange={(e) => {
              const selected = e.target.files ? Array.from(e.target.files) : [];
              if (selected.length > 0) {
                onImportOfflineFiles(selected);
              }
              e.target.value = '';
            }}
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={isImportingOffline}
                onClick={() => fileInputRef.current?.click()}
                className="qt-btn-primary inline-flex min-h-[42px] items-center gap-2 rounded-full px-5 text-xs font-semibold disabled:opacity-60"
              >
                {isImportingOffline ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Upload className="h-3.5 w-3.5" />
                )}
                <span>{isImportingOffline ? 'Saving...' : 'Import audio'}</span>
              </button>

              {offlineTracks.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={() => onPlayList(offlineTracks, false)}
                    className="qt-chip inline-flex min-h-[42px] items-center gap-2 rounded-full px-5 text-xs font-medium"
                  >
                    <Play className="h-3.5 w-3.5 fill-current" />
                    <span>Play</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onPlayList(offlineTracks, true)}
                    className="qt-chip inline-flex min-h-[42px] items-center gap-2 rounded-full px-4 text-xs font-medium"
                  >
                    <Shuffle className="h-3.5 w-3.5" />
                    <span>Shuffle</span>
                  </button>
                </>
              )}
            </div>

            {offlineTracks.length > 0 && totalOfflineBytes > 0 && (
              <span className="font-mono-num text-xs text-[var(--qt-muted)]">
                {formatBytes(totalOfflineBytes)} on device
              </span>
            )}
          </div>

          {offlineTracks.length === 0 ? (
            <div className="qt-surface flex flex-col items-center justify-center gap-3 rounded-2xl px-6 py-14 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[var(--qt-surface-alt)] text-[var(--qt-accent)]">
                <HardDriveDownload className="h-5 w-5" strokeWidth={1.8} />
              </div>
              <div className="space-y-1">
                <p className="font-display text-base font-semibold text-[var(--qt-ink)]">
                  True offline playback
                </p>
                <p className="max-w-xs text-xs text-[var(--qt-muted)]">
                  Import MP3, M4A, WAV, FLAC, or OGG files from your device to play offline with native background audio.
                </p>
              </div>
            </div>
          ) : (
            <div className="divide-y divide-[var(--qt-border)]">
              {offlineTracks.map((track) => (
                <div key={track.id} className="flex items-center gap-3 py-3 sm:gap-4">
                  <button
                    type="button"
                    onClick={() => onPlay(track)}
                    className="flex min-w-0 flex-1 items-center gap-3 text-left"
                  >
                    <TrackArtwork
                      trackId={track.id}
                      title={track.title}
                      thumbnail={track.thumbnail}
                      size="sm"
                      isCurrent={currentTrackId === track.id}
                      isPlaying={isPlaying}
                    />
                    <div className="min-w-0 flex-1">
                      <p
                        className={`truncate text-[14.5px] font-medium ${
                          currentTrackId === track.id
                            ? 'text-[var(--qt-accent)]'
                            : 'text-[var(--qt-ink)]'
                        }`}
                      >
                        {track.title}
                      </p>
                      <p className="mt-0.5 truncate text-xs text-[var(--qt-muted)]">
                        {track.artist}
                        {track.duration ? ` · ${track.duration}` : ''}
                        {track.fileSize ? ` · ${formatBytes(track.fileSize)}` : ''}
                      </p>
                    </div>
                  </button>

                  {playlists.length > 0 && (
                    <select
                      aria-label={`Add ${track.title} to playlist`}
                      defaultValue=""
                      onChange={(e) => {
                        if (e.target.value) {
                          onAddTrackToPlaylist(e.target.value, track.id);
                          e.target.value = '';
                        }
                      }}
                      className="hidden h-9 max-w-[140px] rounded-lg border border-[var(--qt-border-strong)] bg-[var(--qt-surface)] px-2 text-xs text-[var(--qt-ink)] sm:block"
                    >
                      <option value="" disabled>
                        + Playlist
                      </option>
                      {playlists.map((pl) => (
                        <option key={pl.id} value={pl.id}>
                          {pl.name}
                        </option>
                      ))}
                    </select>
                  )}

                  <button
                    type="button"
                    onClick={() => onDeleteOfflineTrack(track.id)}
                    aria-label={`Delete offline file ${track.title}`}
                    className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg text-[var(--qt-muted)] hover:bg-[var(--qt-surface-alt)] hover:text-[var(--qt-accent)]"
                  >
                    <Trash2 className="h-4 w-4" strokeWidth={1.75} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Queue */}
      {tab === 'queue' && (
        <div className="space-y-4">
          {queue.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => onPlayList(queue, false)}
                  className="qt-btn-primary inline-flex min-h-[40px] items-center gap-2 rounded-lg px-4 text-xs font-medium whitespace-nowrap"
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>Play queue</span>
                </button>
                <button
                  type="button"
                  onClick={() => onPlayList(queue, true)}
                  className="qt-btn-subtle inline-flex min-h-[40px] items-center gap-2 rounded-lg px-4 text-xs font-medium whitespace-nowrap"
                >
                  <Shuffle className="h-3.5 w-3.5" />
                  <span>Shuffle</span>
                </button>
              </div>
              <button
                type="button"
                onClick={onClearQueue}
                className="text-xs font-medium text-[var(--qt-muted)] hover:text-[var(--qt-accent)]"
              >
                Clear
              </button>
            </div>
          )}

          {queue.length === 0 ? (
            <p className="py-16 text-center text-sm text-[var(--qt-muted)]">Queue is empty</p>
          ) : (
            <div className="divide-y divide-[var(--qt-border)]">
              {queue.map((track, idx) => (
                <div key={`${track.id}-${idx}`} className="flex items-center gap-2 py-2.5 sm:gap-3">
                  <span className="font-mono-num w-5 shrink-0 text-right text-xs text-[var(--qt-muted)]">
                    {idx + 1}
                  </span>
                  <button
                    type="button"
                    onClick={() => onPlay(track)}
                    className="flex min-w-0 flex-1 items-center gap-2.5 text-left sm:gap-3"
                  >
                    <TrackArtwork
                      trackId={track.id}
                      title={track.title}
                      thumbnail={track.thumbnail}
                      size="xs"
                      isCurrent={currentTrackId === track.id}
                      isPlaying={isPlaying}
                    />
                    <div className="min-w-0 flex-1">
                      <p
                        className={`truncate text-sm font-medium ${
                          currentTrackId === track.id
                            ? 'text-[var(--qt-accent)]'
                            : 'text-[var(--qt-ink)]'
                        }`}
                      >
                        {track.title}
                      </p>
                      <p className="truncate text-xs text-[var(--qt-muted)]">{track.artist}</p>
                    </div>
                  </button>
                  <div className="flex shrink-0 items-center">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => onMoveQueueItem(idx, -1)}
                      aria-label="Move up"
                      className="flex min-h-[40px] min-w-[30px] items-center justify-center rounded-lg text-[var(--qt-muted)] hover:bg-[var(--qt-surface-alt)] disabled:opacity-25 sm:min-w-[34px]"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === queue.length - 1}
                      onClick={() => onMoveQueueItem(idx, 1)}
                      aria-label="Move down"
                      className="flex min-h-[40px] min-w-[30px] items-center justify-center rounded-lg text-[var(--qt-muted)] hover:bg-[var(--qt-surface-alt)] disabled:opacity-25 sm:min-w-[34px]"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveFromQueue(track.id)}
                      aria-label={`Remove ${track.title} from queue`}
                      className="flex min-h-[40px] min-w-[32px] items-center justify-center rounded-lg text-[var(--qt-muted)] hover:bg-[var(--qt-surface-alt)] hover:text-[var(--qt-accent)] sm:min-w-[36px]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Playlists */}
      {tab === 'playlists' && (
        <div className="space-y-6">
          <form onSubmit={handleCreatePlaylist} className="flex max-w-md items-center gap-2">
            <input
              type="text"
              value={newPlaylistName}
              onChange={(e) => setNewPlaylistName(e.target.value)}
              placeholder="New playlist name..."
              aria-label="New playlist name"
              className="qt-surface min-h-[44px] min-w-0 flex-1 rounded-lg px-3 text-sm text-[var(--qt-ink)] placeholder:text-[var(--qt-muted)] focus:border-[var(--qt-border-strong)] focus:outline-none"
            />
            <button
              type="submit"
              className="qt-btn-primary inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-4 text-xs font-medium whitespace-nowrap shrink-0"
            >
              <Plus className="h-4 w-4" />
              <span>Create</span>
            </button>
          </form>

          {activePlaylist ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--qt-border)] pb-3">
                <div>
                  <button
                    type="button"
                    onClick={() => setSelectedPlaylistId(null)}
                    className="text-xs font-medium text-[var(--qt-accent)] hover:underline"
                  >
                    All playlists
                  </button>
                  <h2 className="mt-1 text-lg font-semibold text-[var(--qt-ink)]">
                    {activePlaylist.name}
                  </h2>
                </div>
                {activePlaylist.trackIds.length > 0 && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const list = activePlaylist.trackIds
                          .map((id) => allKnownTracks.get(id))
                          .filter((t): t is Track => Boolean(t));
                        if (list.length > 0) onPlayList(list, false);
                      }}
                      className="qt-btn-primary inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-4 text-xs font-medium"
                    >
                      <Play className="h-3.5 w-3.5" />
                      <span>Play</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const list = activePlaylist.trackIds
                          .map((id) => allKnownTracks.get(id))
                          .filter((t): t is Track => Boolean(t));
                        if (list.length > 0) onPlayList(list, true);
                      }}
                      className="qt-btn-subtle inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-4 text-xs font-medium"
                    >
                      <Shuffle className="h-3.5 w-3.5" />
                      <span>Shuffle</span>
                    </button>
                  </div>
                )}
              </div>

              {activePlaylist.trackIds.length === 0 ? (
                <p className="py-12 text-center text-sm text-[var(--qt-muted)]">Empty playlist</p>
              ) : (
                <div className="divide-y divide-[var(--qt-border)]">
                  {activePlaylist.trackIds.map((trackId) => {
                    const track = allKnownTracks.get(trackId);
                    if (!track) return null;
                    return (
                      <div key={trackId} className="flex items-center gap-3 py-2.5">
                        <button
                          type="button"
                          onClick={() => onPlay(track)}
                          className="flex min-w-0 flex-1 items-center gap-3 text-left"
                        >
                          <TrackArtwork
                            trackId={track.id}
                            title={track.title}
                            thumbnail={track.thumbnail}
                            size="xs"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-medium text-[var(--qt-ink)]">
                              {track.title}
                            </p>
                            <p className="truncate text-xs text-[var(--qt-muted)]">
                              {track.artist}
                            </p>
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => onRemoveTrackFromPlaylist(activePlaylist.id, trackId)}
                          aria-label={`Remove ${track.title} from ${activePlaylist.name}`}
                          className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-[var(--qt-muted)] hover:bg-[var(--qt-surface-alt)] hover:text-[var(--qt-accent)]"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : playlists.length === 0 ? (
            <p className="py-12 text-center text-sm text-[var(--qt-muted)]">No playlists</p>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {playlists.map((pl) => (
                <div
                  key={pl.id}
                  className="qt-surface flex items-center justify-between gap-3 rounded-xl p-4"
                >
                  <button
                    type="button"
                    onClick={() => setSelectedPlaylistId(pl.id)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <h3 className="truncate text-[15px] font-medium text-[var(--qt-ink)]">
                      {pl.name}
                    </h3>
                    <p className="font-mono-num mt-0.5 text-xs text-[var(--qt-muted)]">
                      {pl.trackIds.length} {pl.trackIds.length === 1 ? 'track' : 'tracks'}
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeletePlaylist(pl.id)}
                    aria-label={`Delete playlist ${pl.name}`}
                    className="flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-lg text-[var(--qt-muted)] hover:bg-[var(--qt-surface-alt)] hover:text-[var(--qt-accent)]"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Recently played */}
      {tab === 'recent' && (
        <div className="space-y-4">
          {history.length > 0 && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={onClearHistory}
                className="text-xs font-medium text-[var(--qt-muted)] hover:text-[var(--qt-accent)]"
              >
                Clear listening history
              </button>
            </div>
          )}

          {history.length === 0 ? (
            <p className="py-16 text-center text-sm text-[var(--qt-muted)]">Nothing played yet</p>
          ) : (
            <div className="divide-y divide-[var(--qt-border)]">
              {history.map((entry) => (
                <button
                  key={entry.track.id}
                  type="button"
                  onClick={() => onPlay(entry.track, entry.progressSec)}
                  className="flex w-full items-center gap-3 py-3 text-left transition-colors hover:bg-[var(--qt-surface-alt)]/50 sm:gap-4"
                >
                  <TrackArtwork
                    trackId={entry.track.id}
                    title={entry.track.title}
                    thumbnail={entry.track.thumbnail}
                    size="sm"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[14.5px] font-medium text-[var(--qt-ink)]">
                      {entry.track.title}
                    </p>
                    <p className="font-mono-num mt-0.5 truncate text-xs text-[var(--qt-muted)]">
                      {entry.track.artist}
                      {entry.progressSec > 5 ? ` · ${formatTime(entry.progressSec)}` : ''}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
