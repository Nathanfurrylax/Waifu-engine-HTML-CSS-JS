import { createSafeImg, el, icon } from '../dom.js';
import { showToast } from '../toast.js';

const WEIGHT_FIELDS = [
  { key: 'personality', label: 'Personnalité' },
  { key: 'appearance', label: 'Apparence / style' },
  { key: 'archetype', label: 'Archétype' },
  { key: 'behavior', label: 'Comportement' },
  { key: 'universe', label: 'Univers / ambiance' },
  { key: 'role', label: 'Rôle narratif' },
];

const THEMES = [
  { id: 'midnight', label: 'Midnight Slate', bg: 'linear-gradient(135deg, #0f172a 0%, #162033 55%, #22d3ee 100%)' },
  { id: 'light', label: 'Clair', bg: 'linear-gradient(135deg, #f4f6fa 0%, #ffffff 55%, #0284c7 100%)' },
  { id: 'cyberpunk', label: 'Cyberpunk', bg: 'linear-gradient(135deg, #0b0c14 0%, #141726 55%, #f43f5e 100%)' },
  { id: 'neon', label: 'Néon', bg: 'linear-gradient(135deg, #071017 0%, #0f1c28 55%, #10b981 100%)' },
  { id: 'vibrant', label: 'Vibrant', bg: 'linear-gradient(135deg, #130e24 0%, #1d1636 55%, #ec4899 100%)' },
];

const DENSITIES = [
  { id: 'compact', label: 'Compact' },
  { id: 'comfortable', label: 'Confortable' },
  { id: 'spacious', label: 'Aéré' },
];

export function renderProfileView(state, ctx) {
  const wrap = el('section', { style: 'display:flex; flex-direction:column;' });

  wrap.appendChild(
    el('div', { className: 'section-header' },
      el('div', {},
        el('h1', { className: 'section-title' }, 'Profil & Préférences'),
        el('p', { className: 'section-subtitle' },
          'Gérez votre compte Discord, la pondération des 6 axes de recommandation, l’apparence et vos sessions.',
        ),
      ),
    ),
  );

  // 1. Discord Account Panel
  const discordPanel = el('article', { className: 'panel' },
    el('h2', { style: 'font-size:1.15rem;' }, 'Compte Discord'),
  );

  if (state.user) {
    discordPanel.appendChild(
      el('div', { className: 'discord-header' },
        state.user.avatarUrl
          ? createSafeImg(state.user.avatarUrl, state.user.globalName || state.user.username, 'discord-avatar-lg', state.user.discordId)
          : el('div', {
              className: 'discord-avatar-lg',
              style: 'display:grid; place-items:center; font-weight:700; color:var(--accent);',
            }, (state.user.globalName || state.user.username || 'D').slice(0, 1).toUpperCase()),
        el('div', { style: 'display:flex; flex-direction:column; gap:3px; min-width:0;' },
          el('strong', { style: 'font-size:1.08rem;' }, state.user.globalName || state.user.username),
          el('span', { className: 'muted', style: 'font-size:0.86rem;' }, `@${state.user.username}`),
          el('span', { className: 'subtle mono', style: 'font-size:0.78rem;' }, `ID : ${state.user.discordId}`),
        ),
      ),
    );
    discordPanel.appendChild(
      el('div', { style: 'display:flex; flex-wrap:wrap; gap:10px; margin-top:4px;' },
        el('button', { type: 'button', className: 'btn btn-secondary', onClick: ctx.logout }, 'Déconnexion'),
        el('button', { type: 'button', className: 'btn btn-danger', onClick: ctx.openRgpdDelete }, 'Suppression RGPD'),
      ),
    );
  } else {
    discordPanel.appendChild(
      el('p', { className: 'muted', style: 'font-size:0.9rem; line-height:1.55;' },
        state.discordConfigured
          ? 'Connectez-vous via Discord OAuth2 (scope identify uniquement). Un cookie de session HttpOnly signé JWT isole vos données dans SQLite.'
          : 'La connexion Discord n’est pas encore activée. Ajoutez DISCORD_CLIENT_ID et DISCORD_CLIENT_SECRET dans les variables d’environnement côté serveur (aucune fausse connexion n’est simulée).',
      ),
    );

    if (state.redirectUri) {
      const copyBtn = el('button', {
        type: 'button',
        className: 'btn-ghost btn-sm',
        'aria-label': "Copier l'URL de callback Discord",
        onClick: async () => {
          try {
            await navigator.clipboard.writeText(state.redirectUri);
            showToast('URL de callback copiée.', 'success');
          } catch {
            showToast('Copie impossible automatiquement.', 'info');
          }
        },
      }, icon('copy', 14));

      discordPanel.appendChild(
        el('div', { className: 'field-group' },
          el('span', { className: 'field-label' }, 'URL de redirection OAuth2 à déclarer sur Discord'),
          el('div', { className: 'uri-row' },
            el('span', {}, state.redirectUri),
            copyBtn,
          ),
        ),
      );
    }

    discordPanel.appendChild(
      el('div', { style: 'display:flex; gap:10px;' },
        el('button', {
          type: 'button',
          className: 'btn btn-primary',
          disabled: !state.discordConfigured,
          onClick: ctx.startDiscordLogin,
        }, 'Connexion Discord'),
      ),
    );
  }

  // 2. Appearance Panel (5 themes, 3 densities, animations)
  const appearancePanel = el('article', { className: 'panel' },
    el('h2', { style: 'font-size:1.15rem;' }, 'Apparence'),
    el('div', { className: 'field-group' },
      el('span', { className: 'field-label' }, 'Thème (5 palettes)'),
      el('div', { className: 'theme-grid', role: 'group', 'aria-label': 'Choisir un thème' },
        THEMES.map((t) =>
          el('button', {
            type: 'button',
            className: 'theme-btn',
            'aria-pressed': String(state.appearance.theme === t.id),
            onClick: () => ctx.updateAppearance({ theme: t.id }),
          },
            el('span', { className: 'theme-swatch', style: `background:${t.bg};`, 'aria-hidden': 'true' }),
            el('span', {}, t.label),
          ),
        ),
      ),
    ),
    el('div', { className: 'field-group' },
      el('span', { className: 'field-label' }, 'Densité d’affichage'),
      el('div', { className: 'segmented', role: 'group', 'aria-label': 'Densité d’affichage' },
        DENSITIES.map((d) =>
          el('button', {
            type: 'button',
            className: 'seg-btn',
            'aria-pressed': String(state.appearance.density === d.id),
            onClick: () => ctx.updateAppearance({ density: d.id }),
          }, d.label),
        ),
      ),
    ),
    el('div', { className: 'switch-row' },
      el('div', { style: 'display:flex; flex-direction:column; gap:2px;' },
        el('label', { for: 'toggle-animations', style: 'font-weight:500; font-size:0.9rem;' }, 'Animations fluides'),
        el('span', { className: 'subtle', style: 'font-size:0.8rem;' }, 'Respecte également prefers-reduced-motion.'),
      ),
      el('input', {
        id: 'toggle-animations',
        type: 'checkbox',
        checked: Boolean(state.appearance.animations),
        style: 'width:18px; height:18px; accent-color: var(--accent); cursor:pointer;',
        onChange: (e) => ctx.updateAppearance({ animations: Boolean(e.target.checked) }),
      }),
    ),
  );

  // 3. Weighting Sliders Panel (6 axes + min threshold)
  const draft = { ...state.preferences };
  const valueSpans = {};

  const sliderRows = WEIGHT_FIELDS.map((f) => {
    const valSpan = el('span', { className: 'mono tabular', style: 'color:var(--accent);' }, `${draft[f.key]} %`);
    valueSpans[f.key] = valSpan;
    const input = el('input', {
      type: 'range',
      className: 'range-input',
      id: `weight-${f.key}`,
      min: '0',
      max: '100',
      step: '5',
      value: String(draft[f.key]),
      onInput: (e) => {
        draft[f.key] = Number(e.target.value);
        valSpan.textContent = `${draft[f.key]} %`;
      },
    });
    return el('div', { className: 'slider-row' },
      el('div', { className: 'slider-head' },
        el('label', { for: `weight-${f.key}` }, f.label),
        valSpan,
      ),
      input,
    );
  });

  const thresholdSpan = el('span', { className: 'mono tabular', style: 'color:var(--accent-2);' }, `${draft.minThreshold} %`);
  const thresholdRow = el('div', {
    className: 'slider-row',
    style: 'padding-top:14px; border-top:1px solid var(--border);',
  },
    el('div', { className: 'slider-head' },
      el('label', { for: 'weight-threshold' }, 'Seuil minimal de compatibilité'),
      thresholdSpan,
    ),
    el('input', {
      type: 'range',
      className: 'range-input',
      id: 'weight-threshold',
      min: '0',
      max: '90',
      step: '5',
      value: String(draft.minThreshold),
      onInput: (e) => {
        draft.minThreshold = Number(e.target.value);
        thresholdSpan.textContent = `${draft.minThreshold} %`;
      },
    }),
  );

  const weightsPanel = el('article', { className: 'panel panel-full', 'data-algorithm-locked': 'true' },
    el('div', { style: 'display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:16px;' },
      el('div', { style: 'flex:1 1 320px; min-width:0;' },
        el('h2', { style: 'font-size:1.15rem;' }, 'Pondérations du moteur de recommandation'),
        el('p', { className: 'muted', style: 'font-size:0.88rem; margin-top:2px;' },
          '6 axes fixes et immuables de l’algorithme. Les tags fournis par les APIs (AniList, Jikan, Waifu.pics) servent à prédire les tags de personnages similaires que vous pourriez aimer, sans pénaliser les inconnus.',
        ),
      ),
      el('button', {
        type: 'button',
        className: 'btn btn-primary',
        style: 'flex-shrink:0;',
        onClick: () => ctx.savePreferences(draft),
      }, 'Enregistrer les pondérations'),
    ),
    el('div', { className: 'weights-grid' }, sliderRows),
    thresholdRow,
    el('p', { className: 'subtle', style: 'font-size:0.82rem; border-top:1px solid var(--border); padding-top:12px;' },
      'Structure figée : Personnalité · Apparence / style · Archétype · Comportement · Univers / ambiance · Rôle narratif. Modèle actif : Régression logistique Adam L2 adaptative + Rocchio + k-NN CSLS multi-vues (BM25 / TF-IDF / Tags IDF / SVD latent) + PPMI/Lift + UCB + Re-ranking MMR.',
    ),
    state.engineMetrics
      ? el('div', { style: 'display:flex; flex-direction:column; gap:10px; border-top:1px solid var(--border); padding-top:12px;' },
          el('div', { style: 'display:flex; flex-wrap:wrap; align-items:baseline; justify-content:space-between; gap:8px;' },
            el('strong', { style: 'font-size:0.92rem; color:var(--text);' },
              `Validation croisée réelle (GroupKFold ${state.engineMetrics.evaluation.folds || 5} plis inter-séries)`,
            ),
            el('span', { className: 'subtle mono', style: 'font-size:0.78rem;' },
              `${state.engineMetrics.corpusSize} fiches · ${state.engineMetrics.uniqueTags} tags · ${state.engineMetrics.uniqueTerms} termes${state.engineMetrics.svdDimensions ? ` · SVD ${state.engineMetrics.svdDimensions}D` : ''}`,
            ),
          ),
          el('div', { className: 'data-table-wrap' },
            el('table', { className: 'data-table' },
              el('thead', {},
                el('tr', {},
                  el('th', { scope: 'col' }, 'HitRate@5'),
                  el('th', { scope: 'col' }, 'Baseline pop.'),
                  el('th', { scope: 'col' }, 'Precision@3'),
                  el('th', { scope: 'col' }, 'MRR'),
                  el('th', { scope: 'col' }, 'NDCG@5'),
                  el('th', { scope: 'col' }, 'Couverture'),
                  el('th', { scope: 'col' }, 'Régression L2'),
                ),
              ),
              el('tbody', {},
                el('tr', {},
                  el('td', { className: 'mono tabular', style: 'color:var(--accent); font-weight:600;' },
                    `${state.engineMetrics.evaluation.hitRateAt5} %`,
                  ),
                  el('td', { className: 'mono tabular muted' },
                    `${state.engineMetrics.evaluation.baselineHitRateAt5} %`,
                  ),
                  el('td', { className: 'mono tabular' },
                    `${state.engineMetrics.evaluation.precisionAt3} %`,
                  ),
                  el('td', { className: 'mono tabular' },
                    String(state.engineMetrics.evaluation.mrr),
                  ),
                  el('td', { className: 'mono tabular' },
                    String(state.engineMetrics.evaluation.ndcgAt5 ?? '—'),
                  ),
                  el('td', { className: 'mono tabular' },
                    `${state.engineMetrics.evaluation.predictionCoverage} %`,
                  ),
                  el('td', { className: 'muted', style: 'font-size:0.82rem;' },
                    state.engineMetrics.userModel.trained
                      ? `${state.engineMetrics.userModel.trainingSamples} ex. · Brier ${state.engineMetrics.userModel.brierScore ?? '—'}${state.engineMetrics.userModel.rankingAuc !== null && state.engineMetrics.userModel.rankingAuc !== undefined ? ` · AUC ${state.engineMetrics.userModel.rankingAuc}` : ''}`
                      : 'Non entraînée (0 signal)',
                  ),
                ),
              ),
            ),
          ),
        )
      : null,
  );

  // 4. Session History Panel
  const historyPanel = el('article', { className: 'panel panel-full' },
    el('h2', { style: 'font-size:1.15rem;' }, 'Historique des sessions de recommandation'),
  );

  if (!state.user) {
    historyPanel.appendChild(
      el('p', { className: 'muted', style: 'font-size:0.9rem;' },
        'Connectez-vous avec Discord pour consulter l’historique de vos sessions enregistrées dans SQLite.',
      ),
    );
  } else if (state.sessions.length === 0) {
    historyPanel.appendChild(
      el('p', { className: 'muted', style: 'font-size:0.9rem;' },
        'Aucune session enregistrée pour le moment. Actualisez Découverte pour créer une entrée.',
      ),
    );
  } else {
    historyPanel.appendChild(
      el('div', { className: 'data-table-wrap' },
        el('table', { className: 'data-table' },
          el('thead', {},
            el('tr', {},
              el('th', { scope: 'col' }, 'Date'),
              el('th', { scope: 'col' }, 'Stratégie'),
              el('th', { scope: 'col' }, 'Éléments'),
              el('th', { scope: 'col' }, 'Score moyen'),
              el('th', { scope: 'col' }, 'Répartition'),
            ),
          ),
          el('tbody', {},
            state.sessions.map((s) =>
              el('tr', {},
                el('td', { className: 'mono subtle' }, new Date(s.createdAt).toLocaleString('fr-FR')),
                el('td', {}, s.strategy),
                el('td', { className: 'tabular' }, String(s.itemCount)),
                el('td', { className: 'mono tabular' }, `${Math.round(s.avgScore)} %`),
                el('td', { className: 'muted' }, (s.summary || []).join(' · ')),
              ),
            ),
          ),
        ),
      ),
    );
  }

  wrap.appendChild(
    el('div', { className: 'profile-grid' },
      discordPanel,
      appearancePanel,
      weightsPanel,
      historyPanel,
    ),
  );

  return wrap;
}
