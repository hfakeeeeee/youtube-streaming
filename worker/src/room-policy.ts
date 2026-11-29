import { roomRules } from './generated-room-rules';

export type Tree = Record<string, any>;
const unsafe = new Set(['__proto__', 'prototype', 'constructor']);
export function pathSegments(path: string): string[] {
  const parts = path.split('/');
  if (
    !path ||
    parts.length > 10 ||
    parts.some(
      (key) =>
        !key ||
        key.length > 160 ||
        unsafe.has(key) ||
        /[.$#[\]]/.test(key) ||
        [...key].some((char) => char.charCodeAt(0) < 32),
    )
  )
    throw Error('Invalid data path');
  return parts;
}
export function at(root: Tree, path: string[]): any {
  let value: any = root;
  for (const key of path) {
    if (!value || typeof value !== 'object' || !Object.hasOwn(value, key)) return null;
    value = value[key];
  }
  return value ?? null;
}
export class Snapshot {
  constructor(private value: any) {}
  val(): any {
    return this.value ?? null;
  }
  exists() {
    return this.value !== null && this.value !== undefined;
  }
  child(path: string) {
    return new Snapshot(at(this.value, path.split('/')));
  }
  hasChildren(keys: string[]) {
    return keys.every((key) => this.child(key).exists());
  }
  isString() {
    return typeof this.value === 'string';
  }
  isNumber() {
    return typeof this.value === 'number' && Number.isFinite(this.value);
  }
  isBoolean() {
    return typeof this.value === 'boolean';
  }
}
export interface RuleContext {
  auth: { uid: string };
  root: Snapshot;
  data: Snapshot;
  newData: Snapshot;
  now: number;
  vars: Record<string, string>;
}
export interface CompiledRule {
  path: string[];
  kind: string;
  test: (context: RuleContext) => boolean;
}
function match(pattern: string[], path: string[]) {
  if (pattern.length > path.length) return null;
  const vars: Record<string, string> = {};
  for (let index = 0; index < pattern.length; index++) {
    if (pattern[index].startsWith('$')) vars[pattern[index]] = path[index];
    else if (pattern[index] !== path[index]) return null;
  }
  return vars;
}
function evaluate(
  rule: CompiledRule,
  uid: string,
  before: Tree,
  after: Tree,
  path: string[],
  vars: Record<string, string>,
  now: number,
) {
  try {
    return rule.test({
      auth: { uid },
      root: new Snapshot(before),
      data: new Snapshot(at(before, path)),
      newData: new Snapshot(at(after, path)),
      vars,
      now,
    });
  } catch {
    return false;
  }
}
export function canRead(uid: string, root: Tree, path: string, now = Date.now()) {
  const keys = pathSegments(path);
  // Ban enforcement applies even if stale member records survived import.
  if (keys[0] === 'rooms' && keys[2] !== 'meta' && at(root, ['rooms', keys[1], 'bans', uid]))
    return false;
  return roomRules.some((rule) => {
    const vars = match(rule.path, keys);
    return (
      rule.kind === '.read' &&
      vars &&
      evaluate(rule, uid, root, root, keys.slice(0, rule.path.length), vars, now)
    );
  });
}
export function put(root: Tree, path: string[], value: any) {
  let current = root;
  const parents: Array<[Tree, string]> = [];
  for (const key of path.slice(0, -1)) {
    if (!current[key] || typeof current[key] !== 'object') current[key] = {};
    parents.push([current, key]);
    current = current[key];
  }
  if (value === null) delete current[path.at(-1)!];
  else current[path.at(-1)!] = value;
  for (const [parent, key] of parents.reverse())
    if (Object.keys(parent[key]).length === 0) delete parent[key];
}
function clean(value: any, now: number, depth = 0): any {
  if (depth > 20) throw Error('Data nesting too deep');
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (value && typeof value === 'object') {
    if (Object.keys(value).length === 1 && value['.sv'] === 'timestamp') return now;
    if (Array.isArray(value)) return value.map((item) => clean(item, now, depth + 1));
    const result: Tree = {};
    for (const [key, child] of Object.entries(value)) {
      pathSegments(key);
      const next = clean(child, now, depth + 1);
      if (next !== null) result[key] = next;
    }
    return Object.keys(result).length ? result : null;
  }
  throw Error('Unsupported data');
}
export function applyChanges(uid: string, before: Tree, changes: Tree, now = Date.now()): Tree {
  const paths = Object.keys(changes);
  if (!paths.length || paths.length > 250) throw Error('Invalid update size');
  const parsed = paths.map(pathSegments);
  if (
    paths.some((path, index) =>
      paths.some((other, j) => index !== j && other.startsWith(path + '/')),
    )
  )
    throw Error('Overlapping update paths');
  const roomIDs = new Set(
    parsed.map((keys) =>
      keys[0] === 'rooms' || ['publicRooms', 'roomExpirations'].includes(keys[0])
        ? keys[1]
        : 'invalid',
    ),
  );
  const room = [...roomIDs][0];
  if (roomIDs.size !== 1 || !/^[A-Z2-9]{6}$/.test(room))
    throw Error('Updates must belong to one room');
  if (at(before, ['rooms', room, 'bans', uid])) throw Error('Permission denied');
  const after = structuredClone(before);
  for (let index = 0; index < paths.length; index++)
    put(after, parsed[index], clean(changes[paths[index]], now));
  const previousMember = at(before, ['rooms', room, 'members', uid]);
  const mergedMember = at(after, ['rooms', room, 'members', uid]);
  if (previousMember && mergedMember)
    for (const field of ['lastChatAt', 'lastQueueAt']) {
      if (previousMember[field] !== undefined && mergedMember[field] === undefined)
        mergedMember[field] = previousMember[field];
    }
  const previousVoice = at(before, ['rooms', room, 'voice', uid]);
  const mergedVoice = at(after, ['rooms', room, 'voice', uid]);
  if (
    previousVoice &&
    mergedVoice &&
    previousVoice.forcedMuted !== undefined &&
    mergedVoice.forcedMuted === undefined
  )
    mergedVoice.forcedMuted = previousVoice.forcedMuted;
  for (const keys of parsed) {
    const permitted = roomRules.some((rule) => {
      const vars = match(rule.path, keys);
      return (
        rule.kind === '.write' &&
        vars &&
        evaluate(rule, uid, before, after, keys.slice(0, rule.path.length), vars, now)
      );
    });
    if (!permitted) throw Error('Permission denied');
  }
  // Validate changed ancestors and every non-deleted descendant. A multi-path
  // write sees the full merged new state, while permission checks use old root.
  function validate(path: string[], recurse: boolean) {
    const value = at(after, path);
    if (value === null) return;
    for (const rule of roomRules) {
      if (rule.kind !== '.validate' || rule.path.length !== path.length) continue;
      const vars = match(rule.path, path);
      if (vars && !evaluate(rule, uid, before, after, path, vars, now))
        throw Error('Data validation failed');
    }
    if (recurse && typeof value === 'object')
      for (const key of Object.keys(value)) validate([...path, key], true);
  }
  for (const keys of parsed) {
    for (let length = 1; length < keys.length; length++) validate(keys.slice(0, length), false);
    validate(keys, true);
  }
  const oldOwner = at(before, ['rooms', room, 'meta', 'hostUid']);
  const newOwner = at(after, ['rooms', room, 'meta', 'hostUid']);
  if (
    oldOwner &&
    newOwner &&
    oldOwner !== newOwner &&
    !at(after, ['rooms', room, 'members', newOwner])
  )
    throw Error('New owner must be a room member');
  const listing = at(after, ['publicRooms', room]);
  if (
    listing &&
    listing.ownerUid !== newOwner &&
    paths.some(
      (path) =>
        path.startsWith('publicRooms/') ||
        path === `rooms/${room}/meta` ||
        path === `rooms/${room}/meta/hostUid`,
    )
  )
    throw Error('Public listing owner must match the room');
  // Do not allow direct timestamp writes to bypass room chat/queue throttling.
  const oldMember = at(before, ['rooms', room, 'members', uid]);
  const newMember = at(after, ['rooms', room, 'members', uid]);
  for (const field of ['lastChatAt', 'lastQueueAt'])
    if (
      newMember?.[field] !== undefined &&
      newMember[field] !== oldMember?.[field] &&
      newMember[field] !== now
    )
      throw Error('Invalid server timestamp');
  return after;
}
