# Multitool

Extension Chrome regroupant des outils configurables indépendamment par site, avec synchronisation via `chrome.storage.sync`.

## ✨ Outils inclus

- **Contrôle vidéo** : raccourcis clavier personnalisables (lecture/pause, avance/retour, image par image, vitesse, volume persistant en local, plein écran, Picture-in-Picture) + modèles globaux Copier/Coller.
- **Contrôle des images** : défilement fluide au clic ou au tactile par zones, filtre par taille minimale et sélecteur de classe CSS interactif.
- **Page d'options** : suivi de l'utilisation du stockage synchronisé (`chrome.storage.sync`) et gestionnaire des sites enregistrés.

---

## 📦 Installation (version prête à l'emploi)

1. Rendez-vous sur la page des [**Releases**](https://github.com/ipados2003/Multitool/releases) et téléchargez le fichier **`.zip`** de la dernière version (dans la section **Assets**).
2. Ouvrez **`chrome://extensions/`** dans votre navigateur (Chrome, Edge, Brave, Opera…).
3. Activez le **Mode développeur** (en haut à droite).
4. **Glissez-déposez directement le fichier `.zip`** sur la page des extensions : Multitool s'installe automatiquement.

> **Astuce :** Si votre navigateur n'accepte pas le glisser-déposer du `.zip`, décompressez l'archive puis cliquez sur **Charger l'extension non empaquetée** et sélectionnez le dossier décompressé.

---

## 🛠️ Installation depuis le code source (développement)

1. Clonez ou téléchargez le dépôt (`Code` → `Download ZIP`).
2. Ouvrez **`chrome://extensions/`** et activez le **Mode développeur**.
3. Cliquez sur **Charger l'extension non empaquetée** et sélectionnez le dossier du projet contenant `manifest.json`.