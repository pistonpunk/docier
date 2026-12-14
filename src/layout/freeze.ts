const isFreezable = (value: unknown): value is object =>
  typeof value === 'object' && value !== null;

const deferred = new WeakMap<object, ReadonlySet<string>>();

export const deferKeys = <T extends object>(value: T, keys: ReadonlySet<string>): T => {
  deferred.set(value, keys);
  return value;
};

export const deepFreeze = <T>(value: T): T => {
  if (!isFreezable(value) || Object.isFrozen(value)) return value;
  if (value instanceof Map) {
    for (const entry of value.values()) deepFreeze(entry);
    return value;
  }
  if (value instanceof Set) {
    for (const entry of value.values()) deepFreeze(entry);
    return value;
  }
  Object.freeze(value);
  if (Array.isArray(value)) {
    for (const entry of value) if (isFreezable(entry)) deepFreeze(entry);
    return value;
  }
  const skipped = deferred.get(value);
  for (const key of Object.keys(value)) {
    if (skipped?.has(key) === true) continue;
    const entry = (value as Record<string, unknown>)[key];
    if (isFreezable(entry)) deepFreeze(entry);
  }
  return value;
};
