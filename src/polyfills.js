// Runtime polyfills for older phones that still support ES modules.
// Syntax is handled by @vitejs/plugin-legacy; these fill small browser APIs
// that would otherwise throw during boot and leave a blank white screen.

if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout !== 'function') {
  AbortSignal.timeout = function timeout(ms) {
    var controller = new AbortController();
    setTimeout(function () { controller.abort(); }, ms);
    return controller.signal;
  };
}

if (typeof window !== 'undefined' && typeof window.ResizeObserver !== 'function') {
  // Minimal no-op shim: layout code that observes size must not crash.
  window.ResizeObserver = function ResizeObserver() {
    this.observe = function () {};
    this.unobserve = function () {};
    this.disconnect = function () {};
  };
}

if (typeof window !== 'undefined' && typeof window.requestIdleCallback !== 'function') {
  window.requestIdleCallback = function requestIdleCallback(cb) {
    return window.setTimeout(function () {
      cb({ didTimeout: false, timeRemaining: function () { return 50; } });
    }, 1);
  };
  window.cancelIdleCallback = function cancelIdleCallback(id) {
    window.clearTimeout(id);
  };
}

if (typeof Promise !== 'undefined' && typeof Promise.allSettled !== 'function') {
  Promise.allSettled = function allSettled(iterable) {
    return Promise.all(
      Array.from(iterable).map(function (item) {
        return Promise.resolve(item).then(
          function (value) { return { status: 'fulfilled', value: value }; },
          function (reason) { return { status: 'rejected', reason: reason }; },
        );
      }),
    );
  };
}

if (!Array.prototype.at) {
  Object.defineProperty(Array.prototype, 'at', {
    value: function at(index) {
      var i = Math.trunc(index) || 0;
      if (i < 0) i += this.length;
      return this[i];
    },
    writable: true,
    configurable: true,
  });
}
