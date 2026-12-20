import {
  createSafeImg,
  el,
  formatBucketLabel,
  formatSourceLabel,
  icon,
} from './dom.js';

export function buildCharacterCard(char, { onOpenDetail, onToggleFavorite, onPickCompare, showBucket = true }) {
  const isFav = Boolean(char.userState?.isFavorite);
  const metaParts = [formatSourceLabel(char.source)];
  if (char.series && char.source !== 'waifu_pics') metaParts.push(char.series);
  if (char.favoritesCount > 0) metaParts.push(`${char.favoritesCount.toLocaleString('fr-FR')} fav.`);

  const favBtn = el('button', {
    type: 'button',
    className: 'btn-icon',
    'aria-pressed': String(isFav),
    'aria-label': isFav ? `Retirer ${char.name} des favoris` : `Ajouter ${char.name} aux favoris`,
    onClick: (e) => {
      e.stopPropagation();
      onToggleFavorite(char);
    },
  }, icon('heart', 16));

  const media = el('div', { className: 'char-media' },
    createSafeImg(char.imageUrl, char.name, 'char-img', char.charKey),
    el('div', { className: 'char-media-scrim', 'aria-hidden': 'true' }),
    el('div', { className: 'char-score-overlay' },
      el('span', { className: 'char-score-num tabular' },
        char.coldStart
          ? `Indice ${typeof char.score === 'number' ? char.score : '—'}`
          : typeof char.score === 'number'
            ? `${char.score} %`
            : '—',
      ),
      char.coldStart
        ? el('span', { className: 'char-conf-text' }, 'Exploration (non personnalisé)')
        : char.confidenceLabel
          ? el('span', { className: 'char-conf-text' }, `Confiance ${char.confidenceLabel}`)
          : null,
    ),
  );

  const primaryReason = char.reasons?.[0] || char.description || '';

  const footerActions = el('div', { style: 'display:flex; align-items:center; gap:6px;' },
    onPickCompare
      ? el('button', {
          type: 'button',
          className: 'btn-ghost btn-sm',
          'aria-label': `Comparer ${char.name}`,
          onClick: (e) => {
            e.stopPropagation();
            onPickCompare(char);
          },
        }, icon('compare', 15))
      : null,
    favBtn,
  );

  const openTrigger = el('button', {
    type: 'button',
    style: 'text-align:left; padding:0; display:flex; flex-direction:column; gap:6px; width:100%;',
    onClick: () => onOpenDetail(char),
  },
    el('div', { className: 'char-name' }, char.name),
    el('div', { className: 'char-meta' }, metaParts.join(' · ')),
    primaryReason ? el('div', { className: 'char-reason' }, primaryReason) : null,
  );

  return el('article', { className: 'char-card' },
    el('button', {
      type: 'button',
      style: 'padding:0; display:block; width:100%; text-align:left;',
      'aria-label': `Ouvrir la fiche de ${char.name}`,
      onClick: () => onOpenDetail(char),
    }, media),
    el('div', { className: 'char-body' },
      openTrigger,
      el('div', { className: 'char-footer' },
        el('span', { className: 'char-bucket' },
          showBucket ? formatBucketLabel(char.bucket) : `Couverture ${char.coverage ?? 0} %`,
        ),
        footerActions,
      ),
    ),
  );
}

export function buildSkeletonGrid(count = 8) {
  const items = [];
  for (let i = 0; i < count; i += 1) {
    items.push(el('div', { className: 'skeleton skeleton-card', 'aria-hidden': 'true' }));
  }
  return el('div', { className: 'char-grid', 'aria-label': 'Chargement des personnages' }, items);
}
