/*
 * Toons & Bulles — cas de référence du contrôle qualité
 *  A. Catalogue : fiches complètes et plausibles (titre, année, âge conseillé, public, liens).
 *  B. Quiz : chaque question a 4 réponses distinctes ; les quiz créés par l'IA sont signalés comme tels.
 *  C. Sauvegardes : les anciennes sauvegardes (v1, v2) s'ouvrent sans rien perdre.
 *  D. Non-régression : catalogue et quiz identiques à la référence figée.
 * Garde-fou pendant l'utilisation : chaque sauvegarde importée est contrôlée.
 */
(function () {
  'use strict';
  var Q = window.Qualite;
  if (!Q) return;
  var ANNEE = new Date().getFullYear();

  Q.config({
    logiciel: 'Toons & Bulles',
    version: '1.8.0',
    depot: 'didail84/toons-et-bulles',
    couleur: '#2C5DA8',
    sources: [
      {nom: 'Catalogue (titres, années, résumés en français)', type: 'source', origine: 'Résumés rédigés pour l’appli ; liens et affiches : Wikipédia (base « wikipedia-movie-data », CC BY-SA)', verifieLe: '2026-11-24', revoirApres: 365},
      {nom: 'Âge conseillé et public', type: 'a-confirmer', origine: 'Indication de l’appli — à adapter à chaque enfant', verifieLe: '2026-11-24', revoirApres: 365},
      {nom: 'Quiz de l’histoire (intégrés)', type: 'verifie', origine: 'Questions écrites pour l’appli, structure contrôlée par le banc d’essai', verifieLe: '2026-12-02', revoirApres: 365},
      {nom: 'Quiz créés par Claude', type: 'ia', origine: 'Générés à la demande — marqués « créé par Claude » dans l’appli', verifieLe: '2026-12-02', revoirApres: 365},
      {nom: 'Listes des titres des séries de livres', type: 'source', origine: 'Wikipédia, Babelio', verifieLe: '2026-11-24', revoirApres: 365},
      {nom: 'Affiches, plateformes, livres', type: 'source', origine: 'TMDB et Google Livres (en direct, appli installée seulement)', verifieLe: '2026-12-02', revoirApres: 365}
    ],
    journal: window.QUALITE_JOURNAL || [],
    exempleErreur: 'Ex. : « Le Roi lion » est conseillé dès 3 ans, c’est trop jeune pour nous…'
  });

  /* ---------------- A. Catalogue ---------------- */
  var G = 'A. Catalogue';
  Q.cas('Structure du catalogue', function (t) {
    t.vrai(Array.isArray(window.CT_CATALOG) && window.CT_CATALOG.length > 500, 'catalogue absent ou trop court');
    t.vrai(window.CT_CATALOG.every(function (r) { return Array.isArray(r) && r.length <= window.CT_FIELDS.length; }), 'une ligne a plus de colonnes que prévu');
    t.egal(CAT.length, window.CT_CATALOG.length, 'fiches chargées');
    t.note(CAT.length + ' fiches');
  }, {groupe: G});

  Q.cas('Identifiants uniques, pas de doublon titre + année', function (t) {
    var ids = {}, cles = {}, dId = [], dT = [];
    CAT.forEach(function (f) {
      if (ids[f.id]) dId.push(f.id); ids[f.id] = 1;
      var k = (f.title + '|' + f.year + '|' + f.type).toLowerCase();
      if (cles[k]) dT.push(f.title + ' (' + f.year + ')'); cles[k] = 1;
    });
    t.vrai(!dId.length, 'identifiants en double : ' + dId.slice(0, 5).join(', '));
    t.vrai(!dT.length, 'fiches en double : ' + dT.slice(0, 5).join(', '));
  }, {groupe: G});

  Q.cas('Titres, années, âges et publics plausibles', function (t) {
    var pb = [], sansAnnee = 0, publics = {'Famille': 1, 'Grands enfants et ados': 1, 'Adultes': 1};
    CAT.forEach(function (f) {
      if (!String(f.title || '').trim()) pb.push(f.id + ' sans titre');
      if (!f.year) { sansAnnee++; if (!/^Série de (livres|BD)$/.test(f.type)) pb.push(f.title + ' : année manquante'); }
      else if (!/^\d{4}$/.test(f.year) || +f.year < 1000 || +f.year > ANNEE + 2) pb.push(f.title + ' : année « ' + f.year + ' »');
      if (f.endYear && +f.endYear < +f.year) pb.push(f.title + ' : fin avant début');
      if (!(+f.age >= 1 && +f.age <= 18)) pb.push(f.title + ' : âge conseillé « ' + f.age + ' »');
      if (!publics[f.public]) pb.push(f.title + ' : public « ' + f.public + ' »');
      if (f.public === 'Adultes' && +f.age < 12) pb.push(f.title + ' : public adulte mais âge ' + f.age + ' ans');
    });
    t.vrai(!pb.length, pb.length + ' anomalie(s) : ' + pb.slice(0, 5).join(' ; '));
    if (sansAnnee) t.note(sansAnnee + ' séries de livres ou de BD sans année (à compléter un jour)');
  }, {groupe: G});

  Q.cas('Liens Wikipédia bien formés', function (t) {
    var pb = CAT.filter(function (f) { return f.wiki && !/^https:\/\/[a-z]{2,3}\.wikipedia\.org\/wiki\/\S+$/.test(f.wiki); });
    t.vrai(!pb.length, pb.slice(0, 5).map(function (f) { return f.title + ' : ' + f.wiki; }).join(' ; '));
  }, {groupe: G});

  /* ---------------- Faits vérifiés à la main (cas-reels.js) ---------------- */
  Q.cas('Faits vérifiés à la main (titre, année, réalisateur)', function (t) {
    var faits = window.QUALITE_FAITS || [], pb = [];
    faits.forEach(function (x) {
      var f = CAT_BY_ID.get(x.id);
      if (!f) { pb.push(x.titre + ' : fiche absente'); return; }
      if (f.title !== x.titre) pb.push(x.id + ' : titre « ' + f.title + ' » au lieu de « ' + x.titre + ' »');
      if (x.annee && f.year !== x.annee) pb.push(x.titre + ' : année ' + f.year + ' au lieu de ' + x.annee);
      if (x.realisateur && f.director !== x.realisateur) pb.push(x.titre + ' : « ' + f.director + ' » au lieu de « ' + x.realisateur + ' »');
    });
    t.vrai(!pb.length, pb.join(' ; '));
    t.note(faits.length + ' fiches contrôlées une à une');
  }, {groupe: G});

  /* ---------------- B. Quiz ---------------- */
  var GQ = 'B. Quiz';
  Q.cas('Quiz intégrés : 4 réponses distinctes, fiche existante', function (t) {
    var Qz = window.CT_QUIZ || {}, n = 0, pb = [];
    Object.keys(Qz).forEach(function (id) {
      if (!CAT_BY_ID.has(id)) pb.push('quiz pour une fiche inconnue (' + id + ')');
      (Qz[id] || []).forEach(function (q) {
        n++;
        var rep = q.slice(1).map(function (x) { return norm(x); });
        if (q.length !== 5 || !q.every(function (x) { return String(x || '').trim(); })) pb.push('« ' + q[0] + ' » : question incomplète');
        else if (new Set(rep).size !== 4) pb.push('« ' + q[0] + ' » : deux réponses identiques');
      });
    });
    t.vrai(!pb.length, pb.length + ' anomalie(s) : ' + pb.slice(0, 4).join(' ; '));
    t.note(n + ' questions');
  }, {groupe: GQ});

  Q.cas('Séries et chansons rattachées à des fiches existantes', function (t) {
    var pb = [];
    Object.keys(window.CT_TITLES || {}).forEach(function (id) { if (!CAT_BY_ID.has(id)) pb.push('série ' + id); });
    Object.keys(window.CT_SONGS || {}).forEach(function (id) { if (!CAT_BY_ID.has(id)) pb.push('chansons ' + id); });
    t.vrai(!pb.length, 'fiches introuvables : ' + pb.slice(0, 5).join(', '));
  }, {groupe: GQ});

  Q.cas('Un quiz créé par l’IA est toujours signalé comme tel', function (t) {
    var f = Object.assign(blankFilm(), {id: 'essai-qualite', title: 'Essai', qgen: [['Q1', 'a', 'b', 'c', 'd'], ['Q2', 'a', 'b', 'c', 'd'], ['Q3', 'a', 'b', 'c', 'd'], ['Q4', 'a', 'b', 'c', 'd'], ['Q5', 'a', 'b', 'c', 'd'], ['Q6', 'a', 'b', 'c', 'd']]});
    var s = quizSource(f);
    t.egal(s.kind, 'claude', 'type de quiz');
    t.vrai(/Claude/.test(s.label), 'le libellé doit dire que le quiz est créé par Claude');
    t.egal(parseLoose('Voici : {"questions":[]} fin').questions, [], 'lecture d’une réponse entourée de texte');
    t.egal(parseLoose('pas du JSON'), null, 'réponse illisible refusée');
  }, {groupe: GQ});

  /* ---------------- C. Sauvegardes ---------------- */
  var GS = 'C. Sauvegardes (anciennes versions)';
  var lire = function (d) { return (window.stateFrom.origine || window.stateFrom)(d); };   // sans le garde-fou
  Q.cas('Sauvegarde v1 (liste complète) : avis, notes et enfants conservés', function (t) {
    var f0 = Object.assign({}, CAT[0], {status: 'vu', myNote: 5, notes: 'Adoré'});
    var st = lire({films: CAT.map(function (c) { return c.id === f0.id ? f0 : c; }), lists: [{id: 'l1', name: 'Soirée', ids: [f0.id]}], kids: [{id: 'k1', name: 'Léo', age: 5}]});
    t.vrai(st, 'la sauvegarde v1 ne s’ouvre pas');
    var f = st.films.find(function (x) { return x.id === f0.id; });
    t.vrai(f && f.status === 'vu' && f.myNote === 5 && f.notes === 'Adoré', 'avis et note perdus');
    t.egal(st.kids.map(function (k) { return k.name + ':' + k.age; }), ['Léo:5'], 'profils enfants');
    t.egal(st.lists[0].ids, [f0.id], 'contenu de la liste');
  }, {groupe: GS, etat: true});

  Q.cas('Sauvegarde v2 (fiches modifiées + supprimées)', function (t) {
    var a = CAT[1].id, b = CAT[2].id, over = {};
    over[a] = {id: a, owned: true, status: 'avoir'};
    var st = lire({over: over, deleted: [b], lists: []});
    t.egal(st.films.length, CAT.length - 1, 'nombre de fiches');
    var f = st.films.find(function (x) { return x.id === a; });
    t.vrai(f.owned === true && f.status === 'avoir', 'possession / statut perdus');
    t.egal(f.title, CAT[1].title, 'titre du catalogue conservé');
    t.egal(st.kids.length, 3, 'profils enfants par défaut');
  }, {groupe: GS, etat: true});

  Q.cas('Fichier illisible refusé sans plantage', function (t) {
    t.egal(lire(null), null, 'sauvegarde vide');
    t.egal(lire({truc: 1}), null, 'sauvegarde d’un autre logiciel');
  }, {groupe: GS, etat: true});

  /* ---------------- D. Non-régression ---------------- */
  function empreinte() {
    var ty = {}, pub = {}, nq = 0;
    CAT.forEach(function (f) { ty[f.type] = (ty[f.type] || 0) + 1; pub[f.public] = (pub[f.public] || 0) + 1; });
    Object.keys(window.CT_QUIZ || {}).forEach(function (k) { nq += window.CT_QUIZ[k].length; });
    return {total: CAT.length, parType: ty, parPublic: pub, questions: nq};
  }
  window.QUALITE_FIGER = function () { return {variable: 'CT_REFERENCE_FIGEE', valeur: empreinte()}; };
  Q.cas('Catalogue et quiz identiques à la référence figée', function (t) {
    var ref = window.CT_REFERENCE_FIGEE;
    if (!ref || !ref.total) { t.note('pas encore de référence figée'); return; }
    var e = empreinte();
    t.vrai(e.total >= ref.total, 'des fiches ont disparu : ' + e.total + ' au lieu de ' + ref.total);
    t.egal(e.parType, ref.parType, 'répartition par type');
    t.egal(e.parPublic, ref.parPublic, 'répartition par public');
    t.vrai(e.questions >= ref.questions, 'des questions de quiz ont disparu');
  }, {groupe: 'D. Non-régression'});

  /* ---------------- Garde-fou : contrôle de chaque sauvegarde ouverte ---------------- */
  Q.surveiller('stateFrom', function (st, args) {
    if (!args[0]) return;
    if (!st) { Q.alerte('Sauvegarde non reconnue : rien n’a été importé.'); return; }
    var ids = {}, dbl = 0, vide = 0;
    st.films.forEach(function (f) { if (ids[f.id]) dbl++; ids[f.id] = 1; if (!String(f.title || '').trim()) vide++; });
    if (dbl) Q.alerte(dbl + ' fiche(s) en double dans la sauvegarde importée.');
    if (vide) Q.alerte(vide + ' fiche(s) sans titre dans la sauvegarde importée.');
  });
})();
