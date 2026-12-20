// Lightweight fetch client for backend APIs (strictly credentials: 'include')

async function request(path, options = {}) {
  const res = await fetch(path, {
    credentials: 'include',
    headers: {
      Accept: 'application/json',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {}),
    },
    ...options,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });

  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (!res.ok) {
    const err = new Error(data?.error || `Erreur serveur (${res.status})`);
    err.status = res.status;
    err.payload = data;
    throw err;
  }
  return data;
}

export const api = {
  getMeta: () => request('/api/meta'),
  getMe: () => request('/api/auth/me'),
  getDiscordPopupUrl: () => request('/api/auth/discord/login?mode=url'),
  logout: () => request('/api/auth/logout', { method: 'POST' }),
  deleteAccount: () => request('/api/auth/me', { method: 'DELETE' }),

  getRecommendations: (refresh = false, limit = 18) =>
    request(`/api/recommendations?limit=${encodeURIComponent(limit)}${refresh ? '&refresh=1' : ''}`),

  getEngineMetrics: () => request('/api/engine/metrics'),

  getCatalog: ({ source = 'all', category = 'all', search = '', page = 1, limit = 24, refresh = false } = {}) => {
    const params = new URLSearchParams({
      source,
      category,
      search,
      page: String(page),
      limit: String(limit),
    });
    if (refresh) params.set('refresh', '1');
    return request(`/api/catalog?${params.toString()}`);
  },

  getCharacter: (charKey) => request(`/api/characters/${encodeURIComponent(charKey)}`),
  compare: (leftKey, rightKey) => request('/api/compare', { method: 'POST', body: { leftKey, rightKey } }),

  getFavorites: () => request('/api/favorites'),
  setFavorite: (charKey, favorite) => request('/api/favorites', { method: 'POST', body: { charKey, favorite } }),
  setRating: (charKey, score) => request('/api/ratings', { method: 'POST', body: { charKey, score } }),
  setFeedback: (charKey, action) => request('/api/feedback', { method: 'POST', body: { charKey, action } }),

  savePreferences: (prefs) => request('/api/preferences', { method: 'PUT', body: prefs }),
  saveAppearance: (settings) => request('/api/appearance', { method: 'PUT', body: settings }),
  getSessions: () => request('/api/sessions'),
  sendReport: (charKey, reason, details) =>
    request('/api/reports', { method: 'POST', body: { charKey, reason, details } }),
};
