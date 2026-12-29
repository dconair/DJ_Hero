import type { Analysis } from './analysis/analyse';
import { analyseInWorker, renderInWorker, waveformInWorker } from './music/studio';
import { makeDouble, PRACTICE_TRACKS } from './music/tracks';
import type { TrackAudio, TrackInfo } from './music/types';

/** Etikettfarben für eigene Songs, alle mit schwarzer Schrift lesbar (mindestens 7:1) */
export const LABEL_COLORS = ['#FF9DB0', '#B7E05A', '#C6B3FF', '#FFB84D', '#7FD6F2', '#F2A6E0', '#E8DD6A', '#9BE0B4'];

const DB = 'auf-die-eins';
const STORE = 'songs';

function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE, { keyPath: 'id' });
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
}

async function withStore<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
  try {
    const db = await database();
    return await new Promise((resolve, reject) => {
      const request = work(db.transaction(STORE, mode).objectStore(STORE));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } catch {
    return null; // privater Modus oder eingebettete Seite: Songs gelten dann nur für diese Sitzung
  }
}

interface StoredSong { id: string; info: TrackInfo; file?: Blob }

/** Verwaltet Übungstracks, eigene Songs und Doubles. Audio bleibt auf dem Gerät. */
export class Library {
  tracks: TrackInfo[] = [...PRACTICE_TRACKS];
  private audio = new Map<string, Promise<TrackAudio>>();
  private files = new Map<string, Blob>();
  private order: string[] = [];

  async restore() {
    const stored = (await withStore<StoredSong[]>('readonly', (s) => s.getAll() as IDBRequest<StoredSong[]>)) ?? [];
    for (const song of stored) {
      if (song.info.origin === 'eigen' && !song.file) continue;
      if (song.file) this.files.set(song.id, song.file);
      this.tracks.push(song.info);
    }
  }

  get(id: string) {
    return this.tracks.find((t) => t.id === id);
  }
  get own() {
    return this.tracks.filter((t) => t.origin !== 'uebung');
  }

  private save(info: TrackInfo) {
    return withStore('readwrite', (s) => s.put({ id: info.id, info, file: this.files.get(info.id) }));
  }

  /** Hält höchstens fünf Tracks im Speicher, ein Track belegt rund 28 MB */
  load(info: TrackInfo, onProgress?: (done: number) => void): Promise<TrackAudio> {
    const known = this.audio.get(info.id);
    this.order = [...this.order.filter((id) => id !== info.id), info.id];
    if (known) {
      onProgress?.(1);
      return known;
    }
    while (this.order.length > 5) this.audio.delete(this.order.shift()!);
    const job = info.origin === 'eigen' ? this.decodeOwn(info) : renderInWorker(info, onProgress);
    this.audio.set(info.id, job);
    job.catch(() => this.audio.delete(info.id));
    return job;
  }

  private async decode(file: Blob) {
    const ctx = new OfflineAudioContext(2, 1, 44100);
    const buffer = await ctx.decodeAudioData(await file.arrayBuffer());
    const left = buffer.getChannelData(0);
    return { left, right: buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : left, rate: buffer.sampleRate, seconds: buffer.duration };
  }

  private async decodeOwn(info: TrackInfo): Promise<TrackAudio> {
    const file = this.files.get(info.id);
    if (!file) throw new Error(`Die Datei zu „${info.title}“ fehlt. Bitte neu hinzufügen.`);
    const { left, right, rate } = await this.decode(file);
    const pack = (x: Float32Array) => {
      const out = new Int16Array(x.length);
      for (let i = 0; i < x.length; i++) out[i] = Math.max(-1, Math.min(1, x[i]!)) * 32767;
      return out;
    };
    const audio = { left: pack(left), right: pack(right), rate };
    return { ...audio, waveform: await waveformInWorker(audio, info) };
  }

  /** Eigene Datei einlesen und analysieren */
  async add(file: File, onProgress?: (done: number) => void): Promise<{ info: TrackInfo; analysis: Analysis }> {
    const { left, right, rate, seconds } = await this.decode(file).catch(() => {
      throw new Error(`„${file.name}“ lässt sich nicht lesen. MP3, WAV, FLAC und M4A ohne Kopierschutz funktionieren.`);
    });
    if (seconds < 40) throw new Error(`„${file.name}“ ist zu kurz. Ein Track braucht mindestens 40 Sekunden.`);
    const analysis = await analyseInWorker(left, right, rate, onProgress);
    const name = file.name.replace(/\.[^.]+$/, '').replace(/_/g, ' ');
    const [first, ...rest] = name.split(' - ');
    const info: TrackInfo = {
      id: `song-${Date.now().toString(36)}-${this.own.length}`,
      title: rest.length ? rest.join(' - ') : name,
      subtitle: rest.length ? first! : 'Eigene Datei',
      bpm: analysis.bpm, camelot: analysis.camelot, firstBeat: analysis.firstBeat, sections: analysis.sections, seconds,
      color: LABEL_COLORS[this.own.length % LABEL_COLORS.length]!, origin: 'eigen',
    };
    this.files.set(info.id, file);
    this.tracks.push(info);
    await this.save(info);
    return { info, analysis };
  }

  /** Song ohne Audiodatei: Die App baut ein Double mit gleicher BPM und Tonart */
  async addDouble(o: { title: string; bpm: number; camelot: string }) {
    const index = this.own.length;
    const info = makeDouble({ ...o, id: `double-${Date.now().toString(36)}-${index}`, index });
    info.color = LABEL_COLORS[index % LABEL_COLORS.length]!;
    this.tracks.push(info);
    await this.save(info);
    return info;
  }

  /** Analyse von Hand korrigieren */
  async correct(id: string, change: Partial<Pick<TrackInfo, 'bpm' | 'firstBeat' | 'camelot' | 'title'>>) {
    const info = this.get(id);
    if (!info) return;
    if (change.bpm && info.origin === 'double') info.seconds = ((info.seconds - info.firstBeat - 1.5) * info.bpm) / change.bpm + info.firstBeat + 1.5;
    Object.assign(info, change);
    this.audio.delete(id);
    await this.save(info);
  }

  async remove(id: string) {
    this.tracks = this.tracks.filter((t) => t.id !== id);
    this.audio.delete(id);
    this.files.delete(id);
    await withStore('readwrite', (s) => s.delete(id));
  }
}
