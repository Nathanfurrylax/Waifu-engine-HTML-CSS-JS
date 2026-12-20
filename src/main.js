import { api } from './js/api.js';
import { clear, createSafeImg, el, icon } from './js/dom.js';
import { openCharacterDetailModal, openComparisonModal, openRgpdDeleteModal } from './js/modals.js';
import { showToast } from './js/toast.js';
import { renderCatalogView } from './js/views/catalog.js';
import { renderDiscoverView } from './js/views/discover.js';
import { renderFavoritesView } from './js/views/favorites.js';
import { renderProfileView } from './js/views/profile.js';
import { renderSwipeView } from './js/views/swipe.js';

const LOCAL_PREFS_KEY = 'wre_local_appearance';
const NAV_ITEMS = [
  { id: 'discover', label: 'Découverte', iconName: 'discover' },
  { id: 'swipe', label: 'Swipe', iconName: 'swipe' },
  { id: 'catalog', label: 'Catalogue', iconName: 'catalog' },
  { id: 'favorites', label: 'Favoris', iconName: 'heart' },
  { id: 'profile', label: 'Profil', iconName: 'profile' },
];

const state = {
  route: 'discover',
  discordConfigured: false,
  redirectUri: '',
  user: null,
  stats: { favorites: 0, ratings: 0, feedback: 0 },
  preferences: {
    personality: 75,
    appearance: 50,
    archetype: 65,
    behavior: 60,
    universe: 55,
    role: 50,
    minThreshold: 0,
  },
  appearance: {
    theme: 'midnight',
    density: 'comfortable',
    animations: true,
  },
  sfwCategories: ['waifu', 'neko', 'shinobu', 'megumin', 'smile', 'wave', 'happy', 'wink', 'dance', 'blush'],
  recommendations: [],
  recommendationsPersonalized: false,
  loadingRecs: false,
  recWarning: null,
  discoverBucket: 'all',

  swipeSource: 'anilist',
  swipeCategory: 'waifu',
  swipeDeck: [],
  swipeIndex: 0,
  loadingSwipe: false,
  swipeWarning: null,

  catalogSource: 'all',
  catalogCategory: 'all',
  catalogSearch: '',
  catalogItems: [],
  loadingCatalog: false,
  catalogWarning: null,

  favorites: [],
  compareLeft: '',
  compareRight: '',
  sessions: [],
  engineMetrics: null,
};

function loadLocalAppearance() {
  try {
    const raw = window.localStorage.getItem(LOCAL_PREFS_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (parsed?.theme) state.appearance.theme = parsed.theme;
    if (parsed?.density) state.appearance.density = parsed.density;
    if (typeof parsed?.animations === 'boolean') state.appearance.animations = parsed.animations;
  } catch {
    // Ignore storage access errors
  }
}

function applyAppearance() {
  const root = document.documentElement;
  root.setAttribute('data-theme', state.appearance.theme);
  root.setAttribute('data-density', state.appearance.density);
  root.setAttribute('data-animations', state.appearance.animations ? 'on' : 'off');
  try {
    window.localStorage.setItem(LOCAL_PREFS_KEY, JSON.stringify(state.appearance));
  } catch {
    // Ignore storage write errors
  }
}

function parseRouteFromHash() {
  const hash = (window.location.hash || '').replace(/^#\/?/, '').trim();
  if (NAV_ITEMS.some((n) => n.id === hash)) return hash;
  return 'discover';
}

function renderTopBar() {
  const host = document.getElementById('topbar');
  if (!host) return;
  clear(host);

  const brand = el('a', {
    href: '#discover',
    className: 'brand-mark',
    onClick: (e) => {
      e.preventDefault();
      ctx.navigate('discover');
    },
  }, 'Waifu Engine');

  const nav = el('nav', { className: 'desktop-nav', 'aria-label': 'Navigation principale' },
    NAV_ITEMS.map((item) =>
      el('button', {
        type: 'button',
        className: 'nav-link',
        'aria-current': state.route === item.id ? 'page' : null,
        onClick: () => ctx.navigate(item.id),
      }, item.label),
    ),
  );

  let action;
  if (state.user) {
    action = el('button', {
      type: 'button',
      className: 'user-btn',
      onClick: () => ctx.navigate('profile'),
    },
      state.user.avatarUrl
        ? createSafeImg(state.user.avatarUrl, state.user.username, 'user-avatar-sm', state.user.discordId)
        : null,
      el('span', {}, state.user.globalName || state.user.username),
    );
  } else {
    action = el('button', {
      type: 'button',
      className: 'btn btn-primary btn-sm',
      onClick: state.discordConfigured ? ctx.startDiscordLogin : () => ctx.navigate('profile'),
    }, 'Connexion Discord');
  }

  host.appendChild(
    el('div', { className: 'topbar-inner' },
      brand,
      nav,
      el('div', { className: 'topbar-action' }, action),
    ),
  );
}

function renderMobileNav() {
  const host = document.getElementById('mobile-nav');
  if (!host) return;
  clear(host);

  for (const item of NAV_ITEMS) {
    host.appendChild(
      el('button', {
        type: 'button',
        className: 'mobile-tab',
        'aria-current': state.route === item.id ? 'page' : null,
        onClick: () => ctx.navigate(item.id),
      },
        icon(item.iconName, 20),
        el('span', {}, item.label),
      ),
    );
  }
}

function renderFooter() {
  const host = document.getElementById('site-footer');
  if (!host) return;
  clear(host);
  host.appendChild(
    el('div', { className: 'site-footer-inner' },
      el('span', {}, 'Waifu Recommendation Engine · Données publiques SFW (AniList, Jikan, Waifu.pics)'),
      el('span', {}, 'Les traits inconnus ne sont jamais inventés ni pénalisés.'),
    ),
  );
}

function renderMain() {
  const main = document.getElementById('main-content');
  if (!main) return;
  clear(main);

  let viewNode;
  if (state.route === 'swipe') {
    viewNode = renderSwipeView(state, ctx);
  } else if (state.route === 'catalog') {
    viewNode = renderCatalogView(state, ctx);
  } else if (state.route === 'favorites') {
    viewNode = renderFavoritesView(state, ctx);
  } else if (state.route === 'profile') {
    viewNode = renderProfileView(state, ctx);
  } else {
    viewNode = renderDiscoverView(state, ctx);
  }

  main.appendChild(viewNode);
}

function renderAll() {
  applyAppearance();
  renderTopBar();
  renderMobileNav();
  renderMain();
  renderFooter();
}

let oauthPopupRef = null;
let oauthPollTimer = null;

function stopOAuthPolling() {
  if (oauthPollTimer !== null) {
    window.clearInterval(oauthPollTimer);
    oauthPollTimer = null;
  }
}

window.addEventListener('message', async (event) => {
  if (event.origin !== window.location.origin) return;
  if (!oauthPopupRef || event.source !== oauthPopupRef) return;
  if (event.data?.type === 'OAUTH_AUTH_SUCCESS') {
    stopOAuthPolling();
    oauthPopupRef = null;
    showToast('Connecté avec Discord.', 'success');
    await bootstrapSession();
    await ctx.refreshRecommendations(false);
    renderAll();
  } else if (event.data?.type === 'OAUTH_AUTH_ERROR') {
    stopOAuthPolling();
    oauthPopupRef = null;
    showToast(event.data.error || 'Connexion Discord refusée.', 'error');
  }
});

async function bootstrapSession() {
  try {
    const [meta, me] = await Promise.all([api.getMeta(), api.getMe()]);
    state.discordConfigured = Boolean(meta?.discordConfigured);
    state.redirectUri = meta?.redirectUri || me?.redirectUri || '';
    if (Array.isArray(meta?.sfwCategories)) state.sfwCategories = meta.sfwCategories;

    state.user = me?.user || null;
    state.stats = me?.stats || { favorites: 0, ratings: 0, feedback: 0 };
    if (me?.preferences) state.preferences = { ...state.preferences, ...me.preferences };
    if (state.user && me?.appearance) state.appearance = { ...state.appearance, ...me.appearance };

    if (state.user) {
      const [favRes, sesRes] = await Promise.all([api.getFavorites(), api.getSessions()]);
      state.favorites = favRes?.items || [];
      state.sessions = sesRes?.sessions || [];
    } else {
      state.favorites = [];
      state.sessions = [];
    }
  } catch (err) {
    showToast(err.message || 'Impossible de contacter le serveur.', 'error');
  }
}

function updateCharFavoriteLocal(charKey, isFav) {
  const patch = (list) =>
    list.map((item) =>
      item.charKey === charKey
        ? { ...item, userState: { ...(item.userState || {}), isFavorite: isFav } }
        : item,
    );
  state.recommendations = patch(state.recommendations);
  state.catalogItems = patch(state.catalogItems);
  state.swipeDeck = patch(state.swipeDeck);
}

const ctx = {
  isAuthenticated: () => Boolean(state.user),

  navigate(route) {
    if (!NAV_ITEMS.some((n) => n.id === route)) route = 'discover';
    state.route = route;
    window.history.replaceState(null, '', `#${route}`);
    renderAll();
    window.scrollTo({ top: 0, behavior: state.appearance.animations ? 'smooth' : 'auto' });

    if (route === 'swipe' && state.swipeDeck.length === 0 && !state.loadingSwipe) {
      ctx.loadSwipeDeck(state.swipeSource, state.swipeCategory);
    } else if (route === 'catalog' && state.catalogItems.length === 0 && !state.loadingCatalog) {
      ctx.loadCatalog(false);
    } else if (route === 'favorites' && state.user) {
      api.getFavorites().then((res) => {
        state.favorites = res?.items || [];
        renderMain();
      }).catch(() => {});
    } else if (route === 'profile') {
      api.getEngineMetrics().then((res) => {
        if (res?.metrics) {
          state.engineMetrics = res.metrics;
          renderMain();
        }
      }).catch(() => {});
      if (state.user) {
        api.getSessions().then((res) => {
          state.sessions = res?.sessions || [];
          renderMain();
        }).catch(() => {});
      }
    }
  },

  setDiscoverBucket(bucket) {
    state.discoverBucket = bucket;
    renderMain();
  },

  async refreshRecommendations(refresh = false) {
    state.loadingRecs = true;
    renderMain();
    try {
      const res = await api.getRecommendations(refresh, 18);
      state.recommendations = res?.recommendations || [];
      state.recommendationsPersonalized = Boolean(res?.personalized);
      state.recWarning = res?.sourceWarning || null;
      if (res?.stats) state.stats = res.stats;
      api.getEngineMetrics().then((m) => {
        if (m?.metrics) state.engineMetrics = m.metrics;
      }).catch(() => {});
      if (state.user) {
        api.getSessions().then((s) => { state.sessions = s?.sessions || []; }).catch(() => {});
      }
      if (refresh) showToast('Recommandations actualisées.', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      state.loadingRecs = false;
      renderAll();
    }
  },

  async loadSwipeDeck(source = 'anilist', category = 'waifu', force = false) {
    state.swipeSource = source;
    state.swipeCategory = category;
    state.loadingSwipe = true;
    state.swipeWarning = null;
    renderMain();
    try {
      const res = await api.getCatalog({
        source,
        category: source === 'waifu_pics' ? category : 'all',
        limit: 20,
        refresh: force,
      });
      state.swipeDeck = res?.items || [];
      state.swipeIndex = 0;
      state.swipeWarning = res?.sourceWarning || null;
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      state.loadingSwipe = false;
      renderMain();
    }
  },

  async handleSwipeAction(action, char, cardEl = null) {
    if (!char) return;
    if (cardEl && state.appearance.animations) {
      const tx = action === 'like' ? 320 : action === 'dislike' ? -320 : 0;
      const ty = action === 'favorite' ? -280 : action === 'neutral' ? 240 : 0;
      const rot = action === 'like' ? 14 : action === 'dislike' ? -14 : 0;
      cardEl.style.transform = `translate3d(${tx}px, ${ty}px, 0) rotate(${rot}deg)`;
      cardEl.style.opacity = '0';
    }

    const advance = () => {
      state.swipeIndex += 1;
      renderMain();
    };

    if (cardEl && state.appearance.animations) {
      window.setTimeout(advance, 190);
    } else {
      advance();
    }

    const labels = {
      like: `Aimé : ${char.name}`,
      dislike: `Passé : ${char.name}`,
      neutral: `Neutre : ${char.name}`,
      favorite: `Favori : ${char.name}`,
    };

    if (!state.user) {
      showToast(`${labels[action]} (visiteur — connectez Discord pour sauvegarder).`, 'info', 2500);
      return;
    }

    try {
      if (action === 'favorite') {
        const res = await api.setFavorite(char.charKey, true);
        await api.setFeedback(char.charKey, 'like');
        if (res?.stats) state.stats = res.stats;
        updateCharFavoriteLocal(char.charKey, true);
      } else {
        const res = await api.setFeedback(char.charKey, action);
        if (res?.stats) state.stats = res.stats;
      }
      showToast(labels[action], 'success', 2000);
      api.getFavorites().then((f) => { state.favorites = f?.items || []; }).catch(() => {});
    } catch (err) {
      showToast(err.message, 'error');
    }
  },

  async loadCatalog(force = false) {
    state.loadingCatalog = true;
    state.catalogWarning = null;
    renderMain();
    try {
      const res = await api.getCatalog({
        source: state.catalogSource,
        category: state.catalogCategory,
        search: state.catalogSearch,
        limit: 24,
        refresh: force,
      });
      state.catalogItems = res?.items || [];
      state.catalogWarning = res?.sourceWarning || null;
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      state.loadingCatalog = false;
      renderMain();
      // Restore focus to search input if user was typing
      if (state.route === 'catalog' && state.catalogSearch) {
        const input = document.getElementById('catalog-search');
        if (input) {
          input.focus();
          const len = input.value.length;
          input.setSelectionRange(len, len);
        }
      }
    }
  },

  async toggleFavorite(char) {
    if (!state.user) {
      showToast('Connectez-vous avec Discord pour enregistrer vos favoris.', 'info');
      return;
    }
    const next = !Boolean(char.userState?.isFavorite);
    try {
      const res = await api.setFavorite(char.charKey, next);
      if (res?.stats) state.stats = res.stats;
      updateCharFavoriteLocal(char.charKey, next);
      const favRes = await api.getFavorites();
      state.favorites = favRes?.items || [];
      showToast(next ? `${char.name} ajouté aux favoris.` : `${char.name} retiré des favoris.`, 'success');
      renderMain();
    } catch (err) {
      showToast(err.message, 'error');
    }
  },

  openDetail(char) {
    openCharacterDetailModal(char, {
      isAuthenticated: () => Boolean(state.user),
      onMutated: async () => {
        try {
          const me = await api.getMe();
          if (me?.stats) state.stats = me.stats;
          const favRes = await api.getFavorites();
          state.favorites = favRes?.items || [];
          renderMain();
        } catch {
          // Ignore background refresh error
        }
      },
    });
  },

  sendToComparator(char) {
    if (!state.compareLeft || state.compareLeft === char.charKey) {
      state.compareLeft = char.charKey;
      showToast(`${char.name} placé dans Personnage A.`, 'info');
    } else {
      state.compareRight = char.charKey;
      showToast(`${char.name} placé dans Personnage B.`, 'info');
    }
    ctx.navigate('favorites');
  },

  async runComparison(leftKey, rightKey) {
    if (!leftKey || !rightKey) {
      showToast('Sélectionnez deux personnages à comparer.', 'info');
      return;
    }
    if (leftKey === rightKey) {
      showToast('Choisissez deux personnages différents.', 'info');
      return;
    }
    state.compareLeft = leftKey;
    state.compareRight = rightKey;
    try {
      const res = await api.compare(leftKey, rightKey);
      if (res?.comparison) openComparisonModal(res.comparison);
    } catch (err) {
      showToast(err.message, 'error');
    }
  },

  async savePreferences(nextPrefs) {
    state.preferences = { ...state.preferences, ...nextPrefs };
    if (!state.user) {
      showToast('Pondérations appliquées localement. Connectez Discord pour les sauvegarder dans SQLite.', 'info');
      renderMain();
      return;
    }
    try {
      const res = await api.savePreferences(state.preferences);
      if (res?.preferences) state.preferences = res.preferences;
      showToast('Pondérations enregistrées dans SQLite.', 'success');
      await ctx.refreshRecommendations(false);
    } catch (err) {
      showToast(err.message, 'error');
    }
  },

  async updateAppearance(patch) {
    state.appearance = { ...state.appearance, ...patch };
    applyAppearance();
    renderMain();
    if (!state.user) return;
    try {
      await api.saveAppearance(state.appearance);
    } catch {
      // Keep local theme active even if network fails
    }
  },

  async startDiscordLogin() {
    try {
      const res = await api.getDiscordPopupUrl();
      if (!res?.configured || !res?.url) {
        showToast('Discord OAuth2 n’est pas encore configuré côté serveur.', 'info');
        return;
      }
      const popup = window.open(res.url, 'discord_oauth', 'width=560,height=720');
      if (!popup) {
        showToast('Autorisez les fenêtres pop-up pour vous connecter avec Discord.', 'error');
        return;
      }
      oauthPopupRef = popup;
      stopOAuthPolling();
      oauthPollTimer = window.setInterval(async () => {
        if (!popup.closed) return;
        stopOAuthPolling();
        oauthPopupRef = null;
        await bootstrapSession();
        renderAll();
      }, 600);
    } catch (err) {
      showToast(err.message || 'Connexion Discord non configurée.', 'info');
    }
  },

  async logout() {
    try {
      await api.logout();
      state.user = null;
      state.favorites = [];
      state.sessions = [];
      state.stats = { favorites: 0, ratings: 0, feedback: 0 };
      showToast('Déconnecté.', 'success');
      await ctx.refreshRecommendations(false);
    } catch (err) {
      showToast(err.message, 'error');
    }
  },

  openRgpdDelete() {
    openRgpdDeleteModal(async () => {
      try {
        await api.deleteAccount();
        state.user = null;
        state.favorites = [];
        state.sessions = [];
        state.stats = { favorites: 0, ratings: 0, feedback: 0 };
        showToast('Votre compte et toutes vos données SQLite ont été supprimés.', 'success');
        await ctx.refreshRecommendations(false);
        ctx.navigate('discover');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  },
};

// Keyboard shortcuts for Swipe view (← passer, ↓ neutre, → j'aime, ↑ favori)
window.addEventListener('keydown', (e) => {
  if (state.route !== 'swipe') return;
  const tag = (document.activeElement?.tagName || '').toLowerCase();
  if (['input', 'textarea', 'select', 'dialog'].includes(tag)) return;
  if (document.getElementById('modal-root')?.firstChild) return;
  const current = state.swipeDeck[state.swipeIndex];
  if (!current) return;

  if (e.key === 'ArrowLeft') {
    e.preventDefault();
    ctx.handleSwipeAction('dislike', current);
  } else if (e.key === 'ArrowDown') {
    e.preventDefault();
    ctx.handleSwipeAction('neutral', current);
  } else if (e.key === 'ArrowRight') {
    e.preventDefault();
    ctx.handleSwipeAction('like', current);
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    ctx.handleSwipeAction('favorite', current);
  }
});

window.addEventListener('hashchange', () => {
  state.route = parseRouteFromHash();
  renderAll();
});

async function init() {
  loadLocalAppearance();
  state.route = parseRouteFromHash();
  renderAll();

  const params = new URLSearchParams(window.location.search);
  if (params.get('auth_unconfigured') === '1') {
    showToast('Discord OAuth2 n’est pas encore configuré côté serveur.', 'info');
  } else if (params.get('auth_error')) {
    showToast('La connexion Discord a échoué. Veuillez réessayer.', 'error');
  }

  await bootstrapSession();
  await ctx.refreshRecommendations(false);
  if (state.route === 'swipe') await ctx.loadSwipeDeck(state.swipeSource, state.swipeCategory);
  if (state.route === 'catalog') await ctx.loadCatalog(false);
}

init();
