# Waifu Recommendation Engine

Waifu Recommendation Engine est une application web responsive de découverte et de recommandation de personnages d'anime. Elle associe des données publiques SFW à un moteur de recommandation explicable, avec authentification Discord optionnelle et persistance locale SQLite.

## Fonctionnalités

- Recommandations personnalisées ou sans connexion
- Découverte par similarité directe, proximité et exploration
- Catalogue et recherche dans AniList, Jikan et Waifu.pics
- Swipe avec likes, passes, réponses neutres et favoris
- Comparaison détaillée de deux personnages
- Pondération de six axes de préférence
- Thèmes, densité d'affichage et animations configurables
- Authentification Discord OAuth2
- Favoris, notes, feedback et historique des recommandations
- Suppression complète du compte et des données associées
- Tableau de bord des métriques du moteur
- Interface responsive avec navigation mobile

## Sources de données

Le moteur utilise uniquement des sources publiques HTTPS :

- [AniList](https://anilist.co/) : personnages, séries, descriptions et tags
- [Jikan](https://jikan.moe/) : personnages issus de MyAnimeList
- [Waifu.pics](https://waifu.pics/) : catégories SFW limitées à une liste autorisée

Les traits visibles dans l'interface sont extraits uniquement des métadonnées explicites. Les traits absents restent vides ; ils ne sont ni inventés ni pénalisés.

## Technologies

- TypeScript et Node.js
- Express
- Vite
- JavaScript vanilla côté interface
- SQLite natif via `node:sqlite`
- JWT signé pour les sessions
- Discord OAuth2
- AniList GraphQL, Jikan API et Waifu.pics API

Pour une vue détaillée du pipeline ML, des représentations vectorielles, des modèles d'apprentissage et des formules utilisées, consultez [Architecture du moteur ML](docs/ML_ARCHITECTURE.md).

## Prérequis

- Node.js 22 ou supérieur
- npm, Yarn ou pnpm

SQLite utilise l'implémentation native `node:sqlite`, fournie par les versions récentes de Node.js.

## Installation

```bash
git clone https://github.com/Nathanfurrylax/Waifu-engine-HTML-CSS-JS.git
cd Waifu-engine-HTML-CSS-JS
npm install
cp .env.example .env
```

## Configuration

Modifiez le fichier `.env` selon vos besoins :

```dotenv
# Application
APP_URL="http://localhost:3000"
FRONTEND_URL="http://localhost:3000"
PORT=3000
NODE_ENV="development"

# SQLite
SQLITE_DB_PATH="./data/waifu_engine.sqlite"

# Sessions
JWT_SECRET="une-valeur-aleatoire-de-plus-de-16-caracteres"

# Discord OAuth2 (optionnel)
DISCORD_CLIENT_ID=""
DISCORD_CLIENT_SECRET=""
DISCORD_REDIRECT_URI="http://localhost:3000/api/auth/discord/callback"
```

`GEMINI_API_KEY` est conservée dans l'exemple de configuration pour les environnements AI Studio, mais elle n'est pas utilisée par le moteur actuel.

### Activer Discord OAuth2

1. Créez une application sur le [Discord Developer Portal](https://discord.com/developers/applications).
2. Ajoutez cette URL dans **OAuth2 > Redirects** :

   ```text
   http://localhost:3000/api/auth/discord/callback
   ```

3. Renseignez le client ID, le secret client et l'URI de redirection dans `.env`.
4. Redémarrez le serveur.

Pour une URL publique, utilisez son HTTPS réel dans `APP_URL`, `FRONTEND_URL` et `DISCORD_REDIRECT_URI`.

## Lancement

### Mode développement

```bash
npm run dev
```

L'application est disponible sur `http://localhost:3000`.

### Build de production

```bash
npm run build
npm start
```

Avec `NODE_ENV=production`, Express sert les fichiers générés dans `dist/`.

## Scripts disponibles

| Commande | Description |
| --- | --- |
| `npm run dev` | Lance Express avec Vite en mode développement |
| `npm run build` | Génère l'application dans `dist/` |
| `npm start` | Lance l'application compilée en production |
| `npm run preview` | Prévisualise le build Vite |
| `npm run lint` | Vérifie les types TypeScript |
| `npm run clean` | Supprime `dist/` et `server.js` |

## Structure du projet

```text
.
├── server.ts              # Serveur Express, routes API et démarrage
├── server/
│   ├── auth.ts            # Discord OAuth2 et sessions JWT
│   ├── db.ts              # Schéma SQLite et opérations de données
│   ├── engine.ts          # Scoring, similarité et recommandations
│   ├── ml.ts              # Fonctions ML et modèles statistiques légers
│   ├── sources.ts         # Intégrations AniList, Jikan et Waifu.pics
│   └── types.ts           # Types TypeScript partagés
├── src/
│   ├── main.js            # État principal et routage de l'application
│   ├── js/                # API, cartes, modales et vues
│   ├── assets/images/     # Images locales de repli
│   └── styles.css         # Styles et thèmes
├── data/                  # Base SQLite locale
├── index.html
├── vite.config.ts
└── package.json
```

## API principale

| Méthode | Route | Description |
| --- | --- | --- |
| `GET` | `/api/meta` | Configuration publique de l'application |
| `GET` | `/api/recommendations` | Recommandations et statistiques |
| `GET` | `/api/catalog` | Recherche dans les sources |
| `GET` | `/api/characters/:charKey` | Détails d'un personnage |
| `POST` | `/api/compare` | Comparaison de deux personnages |
| `GET/POST/DELETE` | `/api/auth/*` | Connexion, session et suppression du compte |
| `GET/POST/PUT` | `/api/favorites`, `/api/preferences`, `/api/appearance` | Données utilisateur |

Les opérations protégées exigent une session Discord valide et sont vérifiées avec un contrôle d'origine CSRF.

## Stockage et confidentialité

- Les données utilisateur sont enregistrées dans SQLite.
- Le cookie de session est HttpOnly et signé avec HS256.
- Les mots de passe ne sont pas stockés : l'identification passe par Discord OAuth2.
- Les favoris, évaluations, préférences et apparences sont isolés par utilisateur.
- La suppression du compte retire les données utilisateur de la base.
- Le cache des personnages peut être conservé indépendamment des comptes.
- Les fichiers `.env` et les fichiers SQLite ne sont pas servis par Express.

Pour une valeur par défaut de `JWT_SECRET` stable entre plusieurs instances ou redémarrages, renseignez impérativement une valeur secrète persistante dans `.env`.

## Déploiement

Le serveur peut être déployé sur tout hébergement Node.js prenant en charge les WebSocket-free HTTP, Express et un système de fichiers persistant pour SQLite.

Variables importantes en production :

```dotenv
NODE_ENV="production"
PORT=3000
APP_URL="https://example.com"
FRONTEND_URL="https://example.com"
DISCORD_REDIRECT_URI="https://example.com/api/auth/discord/callback"
JWT_SECRET="secret-long-et-aleatoire"
SQLITE_DB_PATH="/chemin/persistant/waifu_engine.sqlite"
```

Utilisez un volume persistant pour le fichier SQLite lors d'un déploiement conteneurisé.
