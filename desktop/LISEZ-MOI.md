# MAXI Plateforme — application PC (Windows)

Messagerie interne d'entreprise, utilisable par **n'importe quelle société**. Chaque société dispose de son propre espace : ses employés, ses mails et ses fichiers sont totalement séparés de ceux des autres sociétés. Elle fonctionne sur n'importe quel réseau (Wi-Fi, 4G, réseau de l'usine), sans serveur à installer : les données sont hébergées sur Supabase, dans le projet **maxi-plateforme**, séparé de Worker Evaluation 360.

## Installation sur chaque PC

1. Copier `MAXI-Plateforme-Setup-1.0.0.exe` sur le PC (clé USB, partage, e-mail…).
2. Double-cliquer dessus. Si Windows affiche « Windows a protégé votre ordinateur », cliquer sur **Informations complémentaires → Exécuter quand même** (le logiciel n'est pas signé par un certificat payant).
3. Suivre l'assistant (aucun droit administrateur nécessaire). Un raccourci **MAXI Plateforme** est créé sur le bureau et dans le menu Démarrer.

L'application démarre avec Windows et reste dans la zone de notification (à côté de l'horloge) pour recevoir les notifications, même fenêtre fermée. Clic droit sur l'icône pour **Quitter** ou désactiver le démarrage automatique.

## Premier démarrage : créer l'espace de la société

Au premier lancement sur un PC, le logiciel affiche l'écran **Nouvelle société** (sinon : lien « Créer l'espace de votre société » sous l'écran de connexion) :
1. **Nom de la société** (ex. MAXI INDUSTRIES) et **domaine des adresses** (ex. `maxi.com`). Le domaine est unique : deux sociétés ne peuvent pas avoir le même.
2. Nom, prénom, service et mot de passe de l'**administrateur**.
3. **Créer l'espace de la société**. L'identifiant de l'administrateur s'affiche (ex. `kadri.tarek@maxi.com`).

À faire **une seule fois par société**. Sur les autres PC, les employés se connectent simplement avec l'identifiant que l'administrateur leur a donné (après la première connexion sur un PC, `nom.prenom` suffit).

## Créer les comptes (dans le logiciel)

Menu **Administration** (visible par l'administrateur seulement) :
1. Saisir Nom, Prénom, Service, Fonction.
2. Cliquer **Générer un mot de passe** (ou en taper un, 8 caractères minimum).
3. **Créer le compte**. L'adresse `nom.prenom@domaine-de-la-societe` est créée automatiquement.
4. Communiquer l'identifiant et le mot de passe provisoire à l'employé. Il choisira son propre mot de passe à sa première connexion.

Personne ne peut créer de compte en dehors de ce menu. Le bouton **Modifier** permet de changer le service ou le rôle, de désactiver un compte ou de réinitialiser un mot de passe.

## Fonctions

- Mail avec **À**, **CC** (uniquement entre employés de la même société), **Objet** et contenu. Les destinataires sont choisis dans la liste des utilisateurs.
- Mise en forme du texte, **tableaux**, pièces jointes **Word, Excel, PowerPoint, images, PDF** (25 Mo max par fichier).
- Priorité **Normal / Urgent / Très urgent**. Un mail très urgent affiche un bandeau rouge, une notification Windows qui reste affichée et fait clignoter la barre des tâches.
- Notification Windows et son à chaque mail reçu. Le nombre de non-lus s'affiche sur l'icône.
- **Corbeille** : récupérer, supprimer définitivement, vider.
- Pièces jointes : **Ouvrir** (dans Word, Excel…) ou **Enregistrer**.
- Boîte de **1 Go** par utilisateur. Quand elle est pleine, l'archivage démarre : tous les mails et leurs pièces jointes sont copiés dans **Documents\nom.prenom** sur le PC, avec un sommaire `index.html`, puis l'espace est libéré. Un mail n'est supprimé de la plateforme qu'une fois copié. On peut aussi archiver à tout moment (clic sur la jauge).

## Supabase : capacité

Toutes les sociétés partagent le même projet Supabase. Le plan gratuit inclut 1 Go de fichiers et 500 Mo de base de données **au total**, pour toutes les sociétés et tous les utilisateurs. C'est suffisant pour démarrer, mais pour garantir 1 Go par personne il faudra passer au plan Pro (environ 25 $/mois, 100 Go de fichiers). Un projet gratuit inactif pendant 7 jours est mis en pause par Supabase : une utilisation quotidienne l'évite.

## Pour le développeur

- `app/` : code de l'application (Electron). `app/config.json` : adresse et clé publique du projet Supabase.
- `supabase/schema.sql` : structure complète de la base (tables, sécurité, fonctions).
- `./build.sh` : reconstruit l'installateur (Node.js 22, `makensis`).
- `npm start` : lance l'application en mode développement.
