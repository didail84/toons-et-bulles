'use strict';
/* Pont entre la page et l'ordinateur : seulement les quelques fonctions dont l'appli a besoin. */
const {contextBridge, ipcRenderer} = require('electron');

const arg = process.argv.find((a) => a.startsWith('--desk-api='));
const name = arg ? arg.slice('--desk-api='.length) : '';

if (/^[A-Za-z_$][\w$]*$/.test(name)) {
  contextBridge.exposeInMainWorld(name, {
    fetchJson: (url) => ipcRenderer.invoke('desk:fetchJson', url),
    readFile: (p) => ipcRenderer.invoke('desk:readFile', p),
    writeFile: (p, data) => ipcRenderer.invoke('desk:writeFile', p, data),
    chooseFolder: () => ipcRenderer.invoke('desk:chooseFolder'),
    pageShow: (url) => ipcRenderer.invoke('desk:pageShow', url),
    pageEval: (url, code) => ipcRenderer.invoke('desk:pageEval', url, code)
  });
}

/* Didail (socle 3.3, version légère) : contacts communs, sauvegarde automatique, impression, PDF, envoi */
contextBridge.exposeInMainWorld('didail', {
  plateforme: process.platform,
  contacts: () => ipcRenderer.invoke('didail:contacts'),
  contactsEcrire: (t) => ipcRenderer.invoke('didail:contactsEcrire', t),
  sauvegardeAuto: (t) => ipcRenderer.invoke('didail:sauvegardeAuto', t),
  imprimer: (o) => ipcRenderer.invoke('didail:imprimer', o),
  pdf: (o) => ipcRenderer.invoke('didail:pdf', o),
  montrer: (p) => ipcRenderer.invoke('didail:montrer', p),
  mailAvecPJ: (m) => ipcRenderer.invoke('didail:mailAvecPJ', m)
});
