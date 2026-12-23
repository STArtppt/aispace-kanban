import { useEffect, useState } from 'react';

function readList<K extends string>(raw: string | null, validKeys: readonly K[]): K[] | null {
  if (raw === null) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    return parsed.filter((item): item is K => typeof item === 'string' && validKeys.includes(item as K));
  } catch {
    return null;
  }
}

/**
 * 导航栏树的展开节点持久化。
 *
 * 每个视图一个新键（值为展开的节点键数组）。新键不存在或读坏时，用旧的二级 tab 键
 * 作为默认唯一展开项 —— 老用户原来停在哪一栏，升级后还在那一栏。旧键只读不写不删。
 */
export function useOpenNodes<K extends string>({
  storageKey,
  legacyTabKey,
  validKeys,
  fallbackKeys,
}: {
  storageKey: string;
  legacyTabKey: string;
  validKeys: readonly K[];
  fallbackKeys: K[];
}) {
  const [open, setOpen] = useState<K[]>(() => {
    try {
      const existing = readList(localStorage.getItem(storageKey), validKeys);
      if (existing !== null) return existing;
      const legacy = localStorage.getItem(legacyTabKey) || '';
      if ((validKeys as readonly string[]).includes(legacy)) return [legacy as K];
      return fallbackKeys;
    } catch {
      return fallbackKeys;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(open));
    } catch {
      // 存不下就只在本次会话里生效
    }
  }, [storageKey, open]);

  const toggle = (key: K) => {
    setOpen((prev) => (prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key]));
  };

  const expand = (key: K) => {
    setOpen((prev) => (prev.includes(key) ? prev : [...prev, key]));
  };

  // 需要按「当前实际生效的展开集合」写回时用（如兜底展开的节点被用户折叠）
  const replace = (keys: K[]) => {
    setOpen([...new Set(keys)]);
  };

  return { open, toggle, expand, replace };
}
