// 05d §8.3
/* global window, document, setTimeout, setInterval, location */
(function () {
  'use strict';
  var L = window.PosLocal;
  var downSecs = 0; // counted by the 1 s tick, no wall clock (F §6.7)
  var msg = document.getElementById('msg');

  L.invoke('get_hub').then(function (o) { document.getElementById('origin').textContent = o || '(none)'; }).catch(function () {});

  function tick() {
    var s = ++downSecs;
    document.getElementById('down').textContent = s < 120 ? s + ' s' : Math.round(s / 60) + ' min';
  }
  setInterval(tick, 1000);

  function retry() {
    L.invoke('retry_hub').then(function (r) {
      // On success the shell has already navigated to the hub page.
      if (!r.ok) L.setMsg(msg, r.message, 'error');
    }).catch(function (e) { L.setMsg(msg, String(e && e.message || e), 'error'); })
      .then(function () { setTimeout(retry, 5000); });
  }
  retry();

  L.holdToRun(document.getElementById('change'), 5000, function () { location.href = 'setup.html'; });
})();
