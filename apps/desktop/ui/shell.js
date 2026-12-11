// 05d §8: helpers for the shell's own pages. Tauri IPC without the global API (local origin only, §3.4).
/* global window, setTimeout, clearTimeout */
(function () {
  'use strict';
  function invoke(cmd, args) {
    var ipc = window.__TAURI_INTERNALS__;
    if (!ipc || typeof ipc.invoke !== 'function') return Promise.reject(new Error('The desktop app is not ready.'));
    return ipc.invoke(cmd, args || {});
  }
  function setMsg(el, text, kind) {
    el.textContent = text || '';
    el.className = 'msg' + (kind ? ' ' + kind : '');
  }
  // A press held for `ms` (touch or mouse) runs `fn`; a short tap does nothing. [W-20 shape; PIN comes in batch 5]
  function holdToRun(el, ms, fn) {
    var timer = null;
    function start(e) { e.preventDefault(); stop(); timer = setTimeout(fn, ms); }
    function stop() { if (timer) clearTimeout(timer); timer = null; }
    el.addEventListener('pointerdown', start);
    ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (n) { el.addEventListener(n, stop); });
  }
  window.PosLocal = { invoke: invoke, setMsg: setMsg, holdToRun: holdToRun };
})();
