/**
 * Lazy module namespaces — pure TypeScript, no VS Code dependency.
 *
 * Activation used to require the whole extension graph up front:
 * extension.ts imported every handler module and commands.ts imported
 * every other handler, so starting the editor loaded ~88 of 89
 * modules (plus the Gradium SDK and the mic recorder) before the
 * first command could possibly run. For a blind user that delay is
 * dead air at startup.
 *
 * `lazyNamespace(() => require('./github'))` returns a proxy with the
 * module's exact shape; the real module loads on first property
 * access and is cached after that. Command registrations and intent
 * dispatch only touch the handler they actually run, so a session
 * that only reads files aloud never loads GitHub, TDD, app-builder
 * or preview code at all.
 */

const loadedChecks = new WeakMap<object, () => boolean>();

/**
 * Wrap a module loader in a namespace-shaped proxy. The loader runs
 * at most once, on first use; if it throws, the next access retries
 * (a transient load failure must not poison the session).
 */
export function lazyNamespace<T extends object>(load: () => T): T {
  let loaded: T | undefined;
  const bound = new Map<string | symbol, unknown>();
  const ensure = (): T => {
    if (loaded === undefined) {
      loaded = load();
    }
    return loaded;
  };
  const proxy = new Proxy({} as T, {
    get(_target, prop) {
      const mod = ensure();
      const value = Reflect.get(mod, prop, mod);
      if (typeof value !== 'function') {
        return value;
      }
      // Bind functions so a handler using `this` (none today) still
      // sees its own module, not the proxy. Classes are functions
      // too; binding a class keeps `new ns.Class()` and `instanceof`
      // working. Cached, so `ns.foo === ns.foo` stays true.
      let fn = bound.get(prop);
      if (fn === undefined) {
        fn = value.bind(mod);
        bound.set(prop, fn);
      }
      return fn;
    },
    has(_target, prop) {
      return Reflect.has(ensure(), prop);
    },
    ownKeys() {
      return Reflect.ownKeys(ensure());
    },
    getOwnPropertyDescriptor(_target, prop) {
      const descriptor = Reflect.getOwnPropertyDescriptor(ensure(), prop);
      // Proxy invariants: a descriptor reported for a property the
      // target does not have must be configurable.
      return descriptor ? { ...descriptor, configurable: true } : undefined;
    },
    set(_target, prop, value) {
      return Reflect.set(ensure(), prop, value);
    },
  });
  loadedChecks.set(proxy, () => loaded !== undefined);
  return proxy;
}

/** Has this lazy namespace's module been loaded yet? Never loads it. */
export function isLazyLoaded(namespace: object): boolean {
  return loadedChecks.get(namespace)?.() ?? true;
}

/**
 * Run `fn` with the namespace only if it was already loaded — for
 * deactivation cleanup, which must not load a module just to tell it
 * to clear state it never created.
 */
export function ifLazyLoaded<T extends object>(
  namespace: T,
  fn: (mod: T) => void,
): void {
  if (isLazyLoaded(namespace)) {
    fn(namespace);
  }
}
