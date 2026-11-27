import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { FilmSpec, ProcessParams, ProcessRecord, SimResult, Workpiece } from '../core/types';
import { dbGetAll, dbDelete, dbPut, kvGet, kvSet, saveRecord } from '../core/db';
import { createBuiltinWorkpieces, createDefaultParams, DEFAULT_FILMS } from '../core/library';

interface AppContextValue {
  ready: boolean;
  bootError?: string;
  workpieces: Workpiece[];
  films: FilmSpec[];
  records: ProcessRecord[];
  draft?: ProcessParams;
  latestResult?: SimResult;
  setDraft: (p: ProcessParams) => void;
  setLatestResult: (r?: SimResult) => void;
  upsertWorkpiece: (w: Workpiece) => Promise<void>;
  removeWorkpiece: (id: string) => Promise<void>;
  upsertFilm: (f: FilmSpec) => Promise<void>;
  removeFilm: (id: string) => Promise<void>;
  archiveResult: (result: SimResult, name?: string, notes?: string, tags?: string[]) => Promise<ProcessRecord>;
  removeRecord: (id: string) => Promise<void>;
  refreshRecords: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [bootError, setBootError] = useState<string>();
  const [workpieces, setWorkpieces] = useState<Workpiece[]>([]);
  const [films, setFilms] = useState<FilmSpec[]>([]);
  const [records, setRecords] = useState<ProcessRecord[]>([]);
  const [draft, setDraftState] = useState<ProcessParams>();
  const [latestResult, setLatestResult] = useState<SimResult>();

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        let wp = await dbGetAll<Workpiece>('workpieces');
        let fl = await dbGetAll<FilmSpec>('films');
        if (!wp.length) {
          wp = createBuiltinWorkpieces();
          for (const w of wp) await dbPut('workpieces', w);
        }
        if (!fl.length) {
          fl = DEFAULT_FILMS;
          for (const f of fl) await dbPut('films', f);
        }
        const rec = await dbGetAll<ProcessRecord>('records');
        const savedDraft = await kvGet<ProcessParams>('draft-params');
        if (cancelled) return;
        setWorkpieces(wp);
        setFilms(fl);
        setRecords(rec.sort((a, b) => b.createdAt - a.createdAt));
        setDraftState(savedDraft ?? createDefaultParams(wp[0], fl[0].id));
        setReady(true);
      } catch (e) {
        console.error(e);
        setBootError(e instanceof Error ? e.message : String(e));
        setReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const setDraft = useCallback((p: ProcessParams) => {
    setDraftState(p);
    void kvSet('draft-params', structuredClone(p));
  }, []);

  const upsertWorkpiece = useCallback(async (w: Workpiece) => {
    await dbPut('workpieces', w);
    setWorkpieces((prev) => {
      const idx = prev.findIndex((x) => x.id === w.id);
      if (idx < 0) return [...prev, w];
      const copy = prev.slice();
      copy[idx] = w;
      return copy;
    });
  }, []);

  const removeWorkpiece = useCallback(async (id: string) => {
    await dbDelete('workpieces', id);
    setWorkpieces((prev) => prev.filter((w) => w.id !== id));
  }, []);

  const upsertFilm = useCallback(async (f: FilmSpec) => {
    await dbPut('films', f);
    setFilms((prev) => {
      const idx = prev.findIndex((x) => x.id === f.id);
      if (idx < 0) return [...prev, f];
      const copy = prev.slice();
      copy[idx] = f;
      return copy;
    });
  }, []);

  const removeFilm = useCallback(async (id: string) => {
    await dbDelete('films', id);
    setFilms((prev) => prev.filter((f) => f.id !== id));
  }, []);

  const refreshRecords = useCallback(async () => {
    const rec = await dbGetAll<ProcessRecord>('records');
    setRecords(rec.sort((a, b) => b.createdAt - a.createdAt));
  }, []);

  const archiveResult = useCallback(
    async (result: SimResult, name?: string, notes?: string, tags?: string[]) => {
      const record: ProcessRecord = {
        id: crypto.randomUUID(),
        name: name ?? `${result.workpieceName} · ${result.metrics.angleDeg.toFixed(0)}° · ${result.metrics.grade}级`,
        createdAt: Date.now(),
        workpieceId: result.params.workpieceId,
        workpieceName: result.workpieceName,
        filmId: result.params.filmId,
        filmName: result.filmName,
        params: structuredClone(result.params),
        result,
        notes: notes ?? result.params.notes ?? '',
        tags: tags ?? [result.metrics.backend, `${result.metrics.angleDeg}°`]
      };
      await saveRecord(record);
      setRecords((prev) => [record, ...prev]);
      return record;
    },
    []
  );

  const removeRecord = useCallback(async (id: string) => {
    await dbDelete('records', id);
    setRecords((prev) => prev.filter((r) => r.id !== id));
  }, []);

  const value = useMemo<AppContextValue>(
    () => ({
      ready,
      bootError,
      workpieces,
      films,
      records,
      draft,
      latestResult,
      setDraft,
      setLatestResult,
      upsertWorkpiece,
      removeWorkpiece,
      upsertFilm,
      removeFilm,
      archiveResult,
      removeRecord,
      refreshRecords
    }),
    [
      ready, bootError, workpieces, films, records, draft, latestResult, setDraft,
      upsertWorkpiece, removeWorkpiece, upsertFilm, removeFilm, archiveResult, removeRecord, refreshRecords
    ]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp 必须在 AppProvider 内使用');
  return ctx;
}
