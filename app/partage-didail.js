/*
 * Partager et sauvegarde automatique (socle 3.3, version légère) — Ciné Western et Toons & Bulles.
 *  - 📤 Envoyer la fiche ou l'écran par WhatsApp ou mail (PDF de l'écran joint, montré dans son dossier),
 *    carnet de contacts commun à tous les logiciels (Documents/Didail/contacts.json)
 *  - 🖨 Imprimer avec en-tête, date et mention © en pied de page (Ctrl+P)
 *  - Sauvegarde automatique : une copie par jour dans Documents/Didail/Sauvegardes/<logiciel>/ (14 gardées),
 *    au même format que « Exporter une sauvegarde » (donc restaurable avec « Restaurer une sauvegarde »).
 * La page appelle : DidailPartage.installer({logiciel, donnees: () => objetSauvegarde, titre: () => 'Titre affiché'})
 */
(function () {
  'use strict';
  var D = window.didail || null;      // pont de l'application installée (absent dans la page Claude)
  var MENTION = '© DIDIER BELTRAN — Toute reproduction et modification du logiciel est interdite.';
  var conf = {logiciel: document.title, donnees: null, titre: null};
  function esc(t) { return String(t == null ? '' : t).replace(/[&<>"]/g, function (c) { return {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]; }); }
  function telInt(t) {
    var d = String(t || '').replace(/[^\d+]/g, '');
    if (!d) return '';
    if (d.charAt(0) === '+') return d.slice(1);
    if (d.indexOf('00') === 0) return d.slice(2);
    if (d.length === 10 && d.charAt(0) === '0') return '33' + d.slice(1);
    return d;
  }
  function titre() {
    try { var t = conf.titre && conf.titre(); if (t) return t; } catch (e) { /* rien */ }
    var vus = Array.prototype.filter.call(document.querySelectorAll('dialog[open] h2, [role=dialog] h2, .modal h2, .editor h2, .sheet h2, .fiche h2, main h1'), function (h) { return h.offsetParent && h.textContent.trim().length > 2; });
    var t = vus.length ? vus[vus.length - 1].textContent.trim() : '';
    return (t || document.title || conf.logiciel).slice(0, 90);
  }
  function lireContacts() {
    if (D && D.contacts) return D.contacts().then(function (t) { try { var l = JSON.parse(t || '[]'); return Array.isArray(l) ? l : []; } catch (e) { return []; } });
    try { return Promise.resolve(JSON.parse(localStorage.getItem('didail-contacts') || '[]')); } catch (e) { return Promise.resolve([]); }
  }
  function noterContact(c) {
    if (!(c.tel || c.mail)) return Promise.resolve();
    return lireContacts().then(function (l) {
      var ch = function (t) { return String(t || '').replace(/\D/g, ''); };
      var a = l.filter(function (x) { return (c.tel && ch(x.tel) === ch(c.tel)) || (c.mail && (x.mail || '').toLowerCase() === c.mail.toLowerCase()); })[0] || {};
      var n = Object.assign({}, a, {nom: c.nom || a.nom || '', tel: c.tel || a.tel || '', mail: c.mail || a.mail || '', vu: new Date().toISOString(), n: (a.n || 0) + 1, logiciel: conf.logiciel});
      var r = [n].concat(l.filter(function (x) { return x !== a; })).slice(0, 300);
      if (D && D.contactsEcrire) return D.contactsEcrire(JSON.stringify(r, null, 1));
      localStorage.setItem('didail-contacts', JSON.stringify(r));
    });
  }
  function ouvrirLien(url) { var a = document.createElement('a'); a.href = url; a.target = '_blank'; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove(); }

  function imprimer() {
    if (D && D.imprimer) return D.imprimer({titre: titre(), logiciel: conf.logiciel});
    window.print();
  }

  function envoyer() {
    var t = titre(), ancien = document.querySelector('.didail-envoi');
    if (ancien) ancien.remove();
    lireContacts().then(function (cts) {
      var f = document.createElement('div'); f.className = 'didail-envoi'; f.setAttribute('role', 'dialog');
      f.innerHTML = '<div class="didail-boite"><h3>Envoyer</h3><p class="didail-aide">' + esc(t) + '</p>' +
        '<label>Destinataire récent<select class="d-ct"><option value="">— nouveau —</option>' + cts.slice(0, 40).map(function (x, i) { return '<option value="' + i + '">' + esc([x.nom, x.tel, x.mail].filter(Boolean).join(' · ')) + '</option>'; }).join('') + '</select></label>' +
        '<label>Nom<input class="d-nm"></label><label>Téléphone (WhatsApp)<input class="d-tl" placeholder="06 12 34 56 78"></label><label>Mail<input class="d-ml" type="email" placeholder="nom@exemple.fr"></label>' +
        '<label>Message<textarea class="d-tx" rows="4">' + esc(t + ' — ' + conf.logiciel) + '</textarea></label>' +
        (D && D.pdf ? '<label class="d-l"><input type="checkbox" class="d-pj" checked> Joindre le PDF de l’écran</label>' : '') +
        '<div class="didail-actions"><button class="d-wa">🟢 WhatsApp</button><button class="d-mail">✉️ Mail</button><button class="d-cp">📋 Copier</button><button class="d-x">Fermer</button></div>' +
        '<p class="didail-aide">WhatsApp s’ouvre avec le message prêt' + (D && D.pdf ? ' ; le PDF est enregistré et son dossier s’ouvre : glissez-le dans la conversation ou dans le mail' : '') + '.</p></div>';
      document.body.appendChild(f);
      var q = function (s) { return f.querySelector(s); };
      q('.d-ct').onchange = function () { var x = cts[+this.value] || {}; q('.d-nm').value = x.nom || ''; q('.d-tl').value = x.tel || ''; q('.d-ml').value = x.mail || ''; };
      q('.d-x').onclick = function () { f.remove(); };
      f.onclick = function (e) { if (e.target === f) f.remove(); };
      function lire() { return {nom: q('.d-nm').value.trim(), tel: q('.d-tl').value.trim(), mail: q('.d-ml').value.trim(), texte: q('.d-tx').value, pj: !!q('.d-pj') && q('.d-pj').checked}; }
      function pdf(v) { if (!v.pj) return Promise.resolve(''); f.style.display = 'none'; return D.pdf({titre: t, logiciel: conf.logiciel}).then(function (p) { f.style.display = ''; return p; }, function () { f.style.display = ''; return ''; }); }
      q('.d-wa').onclick = function () { var v = lire(); pdf(v).then(function (p) { noterContact(v); ouvrirLien('https://wa.me/' + telInt(v.tel) + '?text=' + encodeURIComponent(v.texte)); if (p) D.montrer(p); f.remove(); }); };
      q('.d-mail').onclick = function () { var v = lire(); pdf(v).then(function (p) { noterContact(v); if (p && D.mailAvecPJ && D.plateforme === 'win32') D.mailAvecPJ({a: v.mail, sujet: t, corps: v.texte, chemin: p}); else { ouvrirLien('mailto:' + encodeURIComponent(v.mail) + '?subject=' + encodeURIComponent(t) + '&body=' + encodeURIComponent(v.texte)); if (p) D.montrer(p); } f.remove(); }); };
      q('.d-cp').onclick = function () { if (navigator.clipboard) navigator.clipboard.writeText(lire().texte); };
    });
  }

  function sauvegardeAuto() {
    if (!D || !D.sauvegardeAuto || !conf.donnees) return;
    try { D.sauvegardeAuto(JSON.stringify(conf.donnees())).catch(function () {}); } catch (e) { /* la sauvegarde ne doit jamais gêner */ }
  }

  function installer(c) {
    Object.assign(conf, c || {});
    var st = document.createElement('style');
    st.textContent = '.mention-propriete .didail-bt{pointer-events:auto;font:inherit;font-size:13px;line-height:1;background:none;border:1px solid transparent;border-radius:6px;color:inherit;padding:1px 4px;margin-right:4px;cursor:pointer}.mention-propriete .didail-bt:hover{border-color:rgba(255,255,255,.4)}' +
      '.didail-envoi{position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:9500;display:flex;align-items:center;justify-content:center}.didail-boite{background:#fffdf8;color:#222;border-radius:12px;padding:16px 18px;width:min(440px,92vw);max-height:90vh;overflow:auto;font:14px/1.4 Inter,system-ui,sans-serif;box-shadow:0 10px 40px rgba(0,0,0,.35)}' +
      '.didail-boite h3{margin:0 0 4px}.didail-boite label{display:block;margin:6px 0;font-size:13px}.didail-boite input:not([type=checkbox]),.didail-boite select,.didail-boite textarea{display:block;width:100%;box-sizing:border-box;margin-top:2px;padding:6px 8px;border:1px solid #ccc;border-radius:7px;font:inherit;background:#fff;color:#222}' +
      '.didail-actions{display:flex;flex-wrap:wrap;gap:6px;margin:10px 0 4px}.didail-actions button{font:inherit;padding:6px 10px;border-radius:8px;border:1px solid #bbb;background:#fff;cursor:pointer}.didail-actions .d-wa,.didail-actions .d-mail{background:#1F7A52;color:#fff;border-color:#1F7A52}.didail-aide{color:#666;font-size:12px;margin:4px 0}' +
      '@media print{.didail-envoi,.mention-propriete .didail-bt{display:none!important}}';
    document.head.appendChild(st);
    var m = document.querySelector('.mention-propriete');
    if (m) {
      var b1 = document.createElement('button'); b1.type = 'button'; b1.className = 'didail-bt'; b1.textContent = '📤'; b1.title = 'Envoyer par WhatsApp ou mail (Ctrl+Maj+E)'; b1.onclick = envoyer;
      var b2 = document.createElement('button'); b2.type = 'button'; b2.className = 'didail-bt'; b2.textContent = '🖨'; b2.title = 'Imprimer (Ctrl+P)'; b2.onclick = imprimer;
      m.insertBefore(b2, m.firstChild); m.insertBefore(b1, b2);
    }
    document.addEventListener('keydown', function (e) {
      var ctrl = e.ctrlKey || e.metaKey;
      if (ctrl && !e.altKey && e.shiftKey && (e.key === 'E' || e.key === 'e')) { e.preventDefault(); envoyer(); }
      else if (ctrl && !e.altKey && !e.shiftKey && (e.key === 'p' || e.key === 'P')) { e.preventDefault(); imprimer(); }
      else if (e.key === 'Escape') { var x = document.querySelector('.didail-envoi'); if (x) x.remove(); }
    });
    setTimeout(sauvegardeAuto, 15000);
    setInterval(sauvegardeAuto, 30 * 60000);
  }
  window.DidailPartage = {installer: installer, envoyer: envoyer, imprimer: imprimer, sauvegardeAuto: sauvegardeAuto, telInt: telInt, MENTION: MENTION};
})();
