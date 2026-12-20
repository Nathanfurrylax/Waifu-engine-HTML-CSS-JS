import { buildCharacterCard, buildSkeletonGrid } from '../cards.js';
import { el, icon } from '../dom.js';

let searchDebounce = null;

export function renderCatalogView(state, ctx) {
  const wrap = el('section', { style: 'display:flex; flex-direction:column;' });

  wrap.appendChild(
    el('div', { className: 'section-header' },
      el('div', {},
        el('h1', { className: 'section-title' }, 'Catalogue SFW'),
        el('p', { className: 'section-subtitle' },
          'Recherche en direct sur AniList, Jikan / MyAnimeList et Waifu.pics SFW avec accès rapide aux favoris et aux fiches détaillées.',
        ),
      ),
      el('button', {
        type: 'button',
        className: 'btn btn-secondary btn-sm',
        disabled: state.loadingCatalog,
        onClick: () => ctx.loadCatalog(true),
      }, icon('refresh', 14), 'Actualiser'),
    ),
  );

  const searchInput = el('input', {
    type: 'search',
    className: 'input',
    id: 'catalog-search',
    placeholder: 'Rechercher un personnage ou une œuvre…',
    'aria-label': 'Rechercher un personnage ou une œuvre',
    value: state.catalogSearch,
    onInput: (e) => {
      const val = e.target.value;
      state.catalogSearch = val;
      if (searchDebounce) window.clearTimeout(searchDebounce);
      searchDebounce = window.setTimeout(() => {
        ctx.loadCatalog(false);
      }, 280);
    },
  });

  const sourceSelect = el('select', {
    className: 'select',
    'aria-label': 'Filtrer par source',
    value: state.catalogSource,
    onChange: (e) => {
      state.catalogSource = e.target.value;
      ctx.loadCatalog(false);
    },
  },
    el('option', { value: 'all', selected: state.catalogSource === 'all' }, 'Toutes les sources'),
    el('option', { value: 'anilist', selected: state.catalogSource === 'anilist' }, 'AniList GraphQL'),
    el('option', { value: 'jikan', selected: state.catalogSource === 'jikan' }, 'Jikan v4 / MAL'),
    el('option', { value: 'waifu_pics', selected: state.catalogSource === 'waifu_pics' }, 'Waifu.pics SFW'),
  );

  const categorySelect = el('select', {
    className: 'select',
    'aria-label': 'Filtrer par catégorie SFW',
    value: state.catalogCategory,
    onChange: (e) => {
      state.catalogCategory = e.target.value;
      ctx.loadCatalog(false);
    },
  },
    el('option', { value: 'all', selected: state.catalogCategory === 'all' }, 'Toutes catégories SFW'),
    state.sfwCategories.map((cat) =>
      el('option', { value: cat, selected: state.catalogCategory === cat },
        cat.charAt(0).toUpperCase() + cat.slice(1),
      ),
    ),
  );

  wrap.appendChild(
    el('div', { className: 'catalog-controls' },
      searchInput,
      sourceSelect,
      categorySelect,
    ),
  );

  if (state.catalogWarning) {
    wrap.appendChild(
      el('div', { className: 'notice-banner notice-banner--warn', role: 'status' },
        el('div', { className: 'notice-copy' },
          el('span', { className: 'notice-desc' }, state.catalogWarning),
        ),
      ),
    );
  }

  if (state.loadingCatalog) {
    wrap.appendChild(buildSkeletonGrid(8));
    return wrap;
  }

  if (state.catalogItems.length === 0) {
    wrap.appendChild(
      el('div', { className: 'empty-state' },
        el('h3', {}, 'Aucun personnage trouvé'),
        el('p', { className: 'muted' }, 'Essayez un autre mot-clé ou changez la source sélectionnée.'),
        el('button', {
          type: 'button',
          className: 'btn btn-secondary',
          onClick: () => {
            state.catalogSearch = '';
            state.catalogSource = 'anilist';
            state.catalogCategory = 'all';
            ctx.loadCatalog(true);
          },
        }, 'Revenir à AniList'),
      ),
    );
    return wrap;
  }

  wrap.appendChild(
    el('p', { className: 'subtle tabular', style: 'font-size:0.84rem; margin-bottom:14px;' },
      `${state.catalogItems.length} personnage(s) affiché(s)`,
    ),
  );

  wrap.appendChild(
    el('div', { className: 'char-grid' },
      state.catalogItems.map((char) =>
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
