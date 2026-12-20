import { buildCharacterCard, buildSkeletonGrid } from '../cards.js';
import { el, icon } from '../dom.js';

export function renderDiscoverView(state, ctx) {
  const wrap = el('section', { style: 'display:flex; flex-direction:column;' });

  // Hero banner with bespoke generated illustration
  const hero = el('div', { className: 'hero' },
    el('img', {
      className: 'hero-bg',
      src: '/src/assets/images/hero_midnight_editorial_1797798664593.jpg',
      alt: 'Observatoire nocturne sur Tokyo',
      decoding: 'async',
    }),
    el('div', { className: 'hero-scrim', 'aria-hidden': 'true' }),
    el('div', { className: 'hero-body' },
      el('div', { className: 'hero-kicker' },
        state.user && state.recommendationsPersonalized
          ? 'Sélection personnalisée selon vos signaux'
          : 'Moteur explicable · Sources publiques SFW',
      ),
      el('h1', { className: 'hero-title' }, 'Des recommandations lisibles, sans traits inventés'),
      el('p', { className: 'hero-lead' },
        'Explorez des personnages issus d’AniList, Jikan et Waifu.pics. Les informations absentes restent neutres et ne pénalisent jamais un score.',
      ),
      el('div', { className: 'hero-actions' },
        el('button', {
          type: 'button',
          className: 'btn btn-primary',
          onClick: () => ctx.navigate('swipe'),
        }, 'Ouvrir le Swipe'),
        el('button', {
          type: 'button',
          className: 'btn btn-secondary',
          disabled: state.loadingRecs,
          onClick: () => ctx.refreshRecommendations(true),
        }, icon('refresh', 15), state.loadingRecs ? 'Actualisation…' : 'Actualiser'),
      ),
    ),
  );
  wrap.appendChild(hero);

  // Honest Discord OAuth2 info banner (never simulates login)
  if (!state.discordConfigured) {
    wrap.appendChild(
      el('div', { className: 'notice-banner notice-banner--warn', role: 'status' },
        el('div', { className: 'notice-copy' },
          el('span', { className: 'notice-title' }, 'Authentification Discord en attente de configuration'),
          el('span', { className: 'notice-desc' },
            'Renseignez DISCORD_CLIENT_ID et DISCORD_CLIENT_SECRET côté serveur pour activer la sauvegarde SQLite personnelle. Le catalogue public reste entièrement navigable.',
          ),
        ),
        el('button', {
          type: 'button',
          className: 'btn btn-secondary btn-sm',
          onClick: () => ctx.navigate('profile'),
        }, 'Voir la configuration'),
      ),
    );
  } else if (!state.user) {
    wrap.appendChild(
      el('div', { className: 'notice-banner', role: 'status' },
        el('div', { className: 'notice-copy' },
          el('span', { className: 'notice-title' }, 'Navigation visiteur'),
          el('span', { className: 'notice-desc' },
            'Connectez-vous avec Discord pour enregistrer vos favoris, vos notes et personnaliser le classement par TF-IDF et traits vérifiés.',
          ),
        ),
        el('button', {
          type: 'button',
          className: 'btn btn-primary btn-sm',
          onClick: ctx.startDiscordLogin,
        }, 'Connexion Discord'),
      ),
    );
  }

  // Stats strip
  wrap.appendChild(
    el('div', { className: 'stats-strip' },
      el('div', { className: 'stat-cell' },
        el('span', { className: 'stat-label' }, 'Favoris'),
        el('span', { className: 'stat-value tabular' }, String(state.stats.favorites ?? 0)),
        el('span', { className: 'stat-note' }, state.user ? 'Synchronisés SQLite' : 'Connexion requise'),
      ),
      el('div', { className: 'stat-cell' },
        el('span', { className: 'stat-label' }, 'Notes (1–10)'),
        el('span', { className: 'stat-value tabular' }, String(state.stats.ratings ?? 0)),
        el('span', { className: 'stat-note' }, `${state.stats.feedback ?? 0} retour(s) swipe`),
      ),
      el('div', { className: 'stat-cell' },
        el('span', { className: 'stat-label' }, 'Seuil actif'),
        el('span', { className: 'stat-value tabular' }, `${state.preferences.minThreshold ?? 0} %`),
        el('span', { className: 'stat-note' }, 'Score minimal affiché'),
      ),
      el('div', { className: 'stat-cell' },
        el('span', { className: 'stat-label' }, 'Profil'),
        el('span', { className: 'stat-value' }, state.user ? 'Actif' : 'Public'),
        el('span', { className: 'stat-note' }, state.recommendationsPersonalized ? 'Classement personnalisé' : 'Populaires AniList'),
      ),
    ),
  );

  if (state.recWarning) {
    wrap.appendChild(
      el('div', { className: 'notice-banner notice-banner--warn', role: 'status' },
        el('div', { className: 'notice-copy' },
          el('span', { className: 'notice-desc' }, state.recWarning),
        ),
      ),
    );
  }

  // Bucket filter toolbar
  const buckets = [
    { id: 'all', label: 'Toutes' },
    { id: 'similarite_directe', label: 'Similarité directe' },
    { id: 'decouverte_proche', label: 'Découverte proche' },
    { id: 'exploration_libre', label: 'Exploration libre' },
  ];

  wrap.appendChild(
    el('div', { className: 'section-header' },
      el('div', {},
        el('h2', { className: 'section-title' },
          state.recommendationsPersonalized ? 'Recommandations pour vous' : 'Sélection populaire AniList',
        ),
        el('p', { className: 'section-subtitle' },
          'Résultats diversifiés entre affinités vérifiées, découvertes proches et exploration libre.',
        ),
      ),
      el('div', { className: 'segmented', role: 'group', 'aria-label': 'Filtrer par stratégie' },
        buckets.map((b) =>
          el('button', {
            type: 'button',
            className: 'seg-btn',
            'aria-pressed': String(state.discoverBucket === b.id),
            onClick: () => ctx.setDiscoverBucket(b.id),
          }, b.label),
        ),
      ),
    ),
  );

  if (state.loadingRecs) {
    wrap.appendChild(buildSkeletonGrid(8));
    return wrap;
  }

  const list = state.discoverBucket === 'all'
    ? state.recommendations
    : state.recommendations.filter((r) => r.bucket === state.discoverBucket);

  if (list.length === 0) {
    wrap.appendChild(
      el('div', { className: 'empty-state' },
        el('h3', {}, 'Aucun résultat pour ce filtre ou seuil'),
        el('p', { className: 'muted' }, 'Abaissez le seuil minimal dans Profil ou choisissez un autre groupe.'),
        el('button', {
          type: 'button',
          className: 'btn btn-secondary',
          onClick: () => {
            ctx.setDiscoverBucket('all');
            ctx.refreshRecommendations(true);
          },
        }, 'Réinitialiser et actualiser'),
      ),
    );
    return wrap;
  }

  wrap.appendChild(
    el('div', { className: 'char-grid' },
      list.map((char) =>
        buildCharacterCard(char, {
          onOpenDetail: ctx.openDetail,
          onToggleFavorite: ctx.toggleFavorite,
          onPickCompare: ctx.sendToComparator,
          showBucket: true,
        }),
      ),
    ),
  );

  return wrap;
}
