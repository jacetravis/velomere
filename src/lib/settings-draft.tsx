"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

type Entry = {
  commit: () => void | Promise<void>;
  discard: () => void;
};

type Session = {
  dirty: boolean;
  mark: (id: string, dirty: boolean) => void;
  register: (id: string, entry: Entry) => () => void;
  commitAll: () => Promise<void>;
  discardAll: () => void;
};

const SettingsDraftContext = createContext<Session | null>(null);

export function SettingsDraftProvider({ children }: { children: ReactNode }) {
  const entries = useRef(new Map<string, Entry>());
  const flags = useRef(new Map<string, boolean>());
  const [dirty, setDirty] = useState(false);
  const publish = useCallback(() => {
    const next = [...flags.current.values()].some(Boolean);
    setDirty((current) => (current === next ? current : next));
  }, []);
  const mark = useCallback((id: string, value: boolean) => {
    flags.current.set(id, value);
    publish();
  }, [publish]);
  const register = useCallback((id: string, entry: Entry) => {
    entries.current.set(id, entry);
    return () => {
      entries.current.delete(id);
      flags.current.delete(id);
      publish();
    };
  }, [publish]);
  const commitAll = useCallback(async () => {
    const pending = [...entries.current.values()];
    const results = await Promise.allSettled(pending.map((entry) => entry.commit()));
    const failed = results.filter((result) => result.status === "rejected").length;
    if (failed) {
      throw new Error(failed === results.length ? "Settings could not be saved." : "Some settings could not be saved.");
    }
  }, []);
  const discardAll = useCallback(() => {
    entries.current.forEach((entry) => entry.discard());
  }, []);
  const value = useMemo(
    () => ({ dirty, mark, register, commitAll, discardAll }),
    [dirty, mark, register, commitAll, discardAll],
  );
  return <SettingsDraftContext.Provider value={value}>{children}</SettingsDraftContext.Provider>;
}

export function useSettingsDraft() {
  return useContext(SettingsDraftContext);
}

export function useDraftValue<T>(
  id: string,
  saved: T,
  write: (value: T) => void | Promise<void>,
  equals?: (left: T, right: T) => boolean,
) {
  const session = useSettingsDraft();
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const equalsRef = useRef(equals ?? Object.is);
  equalsRef.current = equals ?? Object.is;
  const writeRef = useRef(write);
  writeRef.current = write;
  const [value, setValue] = useState(saved);
  const valueRef = useRef(value);
  const savedRef = useRef(saved);
  const seenId = useRef(id);
  const [generation, setGeneration] = useState(0);
  valueRef.current = value;

  useEffect(() => {
    if (seenId.current !== id) {
      seenId.current = id;
      savedRef.current = saved;
      setValue(saved);
      return;
    }
    if (equalsRef.current(saved, savedRef.current)) return;
    const untouched = equalsRef.current(valueRef.current, savedRef.current);
    savedRef.current = saved;
    if (untouched) setValue(saved);
  }, [id, saved]);

  useEffect(() => {
    const current = sessionRef.current;
    if (!current) return;
    return current.register(id, {
      commit: async () => {
        const snapshot = valueRef.current;
        await writeRef.current(snapshot);
        savedRef.current = snapshot;
        setGeneration((item) => item + 1);
      },
      discard: () => {
        setValue(savedRef.current);
        setGeneration((item) => item + 1);
      },
    });
  }, [id]);

  useEffect(() => {
    sessionRef.current?.mark(id, !equalsRef.current(value, savedRef.current));
  }, [id, value, generation]);

  return [value, setValue, !equalsRef.current(value, saved)] as const;
}
