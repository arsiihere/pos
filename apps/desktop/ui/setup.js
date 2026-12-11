// 05d §8.1
/* global window, document, setTimeout */
(function () {
  'use strict';
  var L = window.PosLocal;
  var addr = document.getElementById('addr');
  var connect = document.getElementById('connect');
  var addrMsg = document.getElementById('addr-msg');
  var roleMsg = document.getElementById('role-msg');
  var origin = null;

  L.invoke('get_hub').then(function (o) { if (o) addr.value = o.replace(/^http:\/\//, ''); }).catch(function () {});
  addr.focus();

  function show(id) {
    document.getElementById('address').classList.toggle('hidden', id !== 'address');
    document.getElementById('role').classList.toggle('hidden', id !== 'role');
  }

  function tryConnect() {
    connect.disabled = true;
    L.setMsg(addrMsg, 'Checking…');
    L.invoke('probe_hub', { address: addr.value }).then(function (r) {
      connect.disabled = false;
      if (r.ok) { origin = r.origin; L.setMsg(addrMsg, ''); show('role'); return; }
      L.setMsg(addrMsg, r.message, 'error');
      if (r.result === 'starting') setTimeout(tryConnect, 3000);
    }).catch(function (e) { connect.disabled = false; L.setMsg(addrMsg, String(e && e.message || e), 'error'); });
  }

  connect.addEventListener('click', tryConnect);
  addr.addEventListener('keydown', function (e) { if (e.key === 'Enter') tryConnect(); });
  document.getElementById('back').addEventListener('click', function () { show('address'); addr.focus(); });

  Array.prototype.forEach.call(document.querySelectorAll('[data-role]'), function (b) {
    b.addEventListener('click', function () {
      L.setMsg(roleMsg, 'Opening the hub…');
      L.invoke('set_hub', { origin: origin, role: b.getAttribute('data-role') })
        .catch(function (e) { L.setMsg(roleMsg, String(e && e.message || e), 'error'); });
    });
  });
})();
