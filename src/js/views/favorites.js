import { buildCharacterCard } from '../cards.js';
import { el, icon } from '../dom.js';

export function renderFavoritesView(state, ctx) {
  const wrap = el('section', { style: 'display:flex; flex-direction:column;' });

  wrap.appendChild(
    el('div', { className: 'section-header' },
      el('div', {},
        el('h1', { className: 'section-title' }, 'Favoris & Comparateur'),
        el('p', { className: 'section-subtitle' },
          'Retrouvez vos personnages favoris et comparez deux fiches côte à côte sans pénaliser les traits inconnus.',
        ),
      ),
    ),
  );

  // Build available pool for comparator: prioritize favorites, fallback to loaded recommendations/catalog
  const poolMap = new Map();
  for (const ch of [...state.favorites, ...state.recommendations, ...state.catalogItems]) {
    if (!poolMap.has(ch.charKey)) poolMap.set(ch.charKey, ch);
  }
  const pool = Array.from(poolMap.values());

  const leftVal = state.compareLeft || pool[0]?.charKey || '';
  const rightVal = state.compareRight || pool[1]?.charKey || pool[0]?.charKey || '';

  const leftSelect = el('select', {
    className: 'select',
    id: 'compare-left',
    'aria-label': 'Premier personnage à comparer',
    onChange: (e) => { state.compareLeft = e.target.value; },
  },
    pool.map((c) => el('option', { value: c.charKey, selected: c.charKey === leftVal }, c.name)),
  );

  const rightSelect = el('select', {
    className: 'select',
    id: 'compare-right',
    'aria-label': 'Deuxième personnage à comparer',
    onChange: (e) => { state.compareRight = e.target.value; },
  },
    pool.map((c) => el('option', { value: c.charKey, selected: c.charKey === rightVal }, c.name)),
  );

  wrap.appendChild(
    el('div', { className: 'comparator-bar' },
      el('div', { className: 'comparator-slots' },
        el('div', { className: 'field-group' },
          el('label', { className: 'field-label', for: 'compare-left' }, 'Personnage A'),
          leftSelect,
        ),
        el('div', { className: 'field-group' },
          el('label', { className: 'field-label', for: 'compare-right' }, 'Personnage B'),
          rightSelect,
        ),
      ),
      el('button', {
        type: 'button',
        className: 'btn btn-primary',
        disabled: pool.length < 2,
        onClick: () => ctx.runComparison(leftSelect.value, rightSelect.value),
      }, icon('compare', 16), 'Comparer'),
    ),
  );

  if (!state.user) {
    wrap.appendChild(
      el('div', { className: 'empty-state' },
        el('h3', {}, 'Connectez Discord pour sauvegarder vos favoris'),
        el('p', { className: 'muted', style: 'max-width:48ch;' },
          'Vos favoris sont isolés par compte Discord dans SQLite. En attendant, vous pouvez déjà tester le comparateur ci-dessus avec les fiches publiques.',
        ),
        el('button', {
          type: 'button',
          className: state.discordConfigured ? 'btn btn-primary' : 'btn btn-secondary',
          onClick: state.discordConfigured ? ctx.startDiscordLogin : () => ctx.navigate('profile'),
        }, state.discordConfigured ? 'Connexion Discord' : 'Configurer Discord'),
      ),
    );
    return wrap;
  }

  if (state.favorites.length === 0) {
    wrap.appendChild(
      el('div', { className: 'empty-state' },
        el('h3', {}, 'Aucun favori pour le moment'),
        el('p', { className: 'muted' }, 'Ajoutez des personnages depuis Découverte, Swipe ou Catalogue.'),
        el('button', {
          type: 'button',
          className: 'btn btn-primary',
          onClick: () => ctx.navigate('discover'),
        }, 'Explorer les recommandations'),
      ),
    );
    return wrap;
  }

  wrap.appendChild(
    el('h2', { className: 'section-title', style: 'font-size:1.2rem; margin-bottom:14px;' },
      `Vos favoris (${state.favorites.length})`,
    ),
  );

  wrap.appendChild(
    el('div', { className: 'char-grid' },
      state.favorites.map((char) =>
        buildCharacterCard(char, {
          onOpenDetail: ctx.openDetail,
          onToggleFavorite: ctx.toggleFavorite,
          onPickCompare: ctx.sendToComparator,
          showBucket: false,
        }),
      ),
    ),
  );

  return wrap;
}
