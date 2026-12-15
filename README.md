# MAXI Plateforme

Messagerie interne d'entreprise, utilisable par n'importe quelle société, sur **PC Windows**, **Android** et **iPhone**. Toutes les versions utilisent la même base Supabase : mêmes comptes, mêmes mails, mêmes sociétés.

## Téléchargements

| Appareil | Comment l'installer |
|---|---|
| **PC Windows** | [MAXI-Plateforme-Setup.exe](../../releases/tag/windows) : télécharger puis double-cliquer |
| **Android** | [MAXI-Plateforme.apk](../../releases/download/android/MAXI-Plateforme.apk) : ouvrir le lien sur le téléphone, télécharger, ouvrir le fichier et autoriser « Installer des applications inconnues » |
| **iPhone / iPad** | Ouvrir **https://tarekaston.github.io/maxi-plateforme/** dans **Safari**, bouton Partager ⬆️ puis **« Sur l'écran d'accueil »**. L'icône MAXI apparaît comme une application. |

Les applications sont recompilées automatiquement par GitHub (onglet **Actions**) à chaque modification du code.

## Première utilisation

1. Sur n'importe quel appareil, écran **Nouvelle société** : nom de la société, domaine des adresses (ex. `maxi.com`), administrateur.
2. L'administrateur crée les comptes des employés dans **Administration**.
3. Chaque employé se connecte avec `nom.prenom@domaine` et son mot de passe provisoire, puis choisit le sien.

## Notifications

- **Windows** : notification à chaque mail, même fenêtre fermée (le logiciel reste près de l'horloge).
- **Android** : notification du téléphone quand l'application est ouverte ou en arrière-plan récent.
- **iPhone** : notification quand l'application est ouverte (iOS 16.4 ou plus, application ajoutée à l'écran d'accueil, notifications autorisées).

Pour recevoir les notifications même application complètement fermée sur téléphone, il faudra ajouter Firebase (Android) et un compte Apple Developer (iPhone) : c'est l'étape suivante possible.

## Contenu du dépôt

- `www/` : interface (commune au téléphone et au web)
- `android/`, `ios/` : projets natifs (Capacitor)
- `desktop/` : logiciel Windows (Electron)
- `supabase/schema.sql` : base de données
- `.github/workflows/` : compilations automatiques (APK, site iPhone, .exe)

## Application iPhone native (App Store)

Le dossier `ios/` contient le projet Xcode prêt. Pour le publier sur l'App Store ou TestFlight, il faut un **Mac avec Xcode** et un **compte Apple Developer** (99 $/an) : `npm ci && npx cap sync ios && npx cap open ios`, puis Product → Archive.

## Sécurité

- La clé Supabase présente dans le code est la clé **publique** (prévue pour être dans les applications). Les données sont protégées par les règles de la base : chaque utilisateur ne voit que ses mails, chaque société que ses employés.
- `android/app/maxi-release.keystore` signe l'APK. Il doit rester le même pour que les mises à jour s'installent par-dessus l'ancienne version.
