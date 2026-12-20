import { createSafeImg, el, formatSourceLabel, icon } from '../dom.js';

export function renderSwipeView(state, ctx) {
  const wrap = el('section', { style: 'display:flex; flex-direction:column;' });

  wrap.appendChild(
    el('div', { className: 'section-header' },
      el('div', {},
        el('h1', { className: 'section-title' }, 'Swipe interactif'),
        el('p', { className: 'section-subtitle' },
          'Glissez une carte ou utilisez les boutons et flèches du clavier pour affiner vos préférences.',
        ),
      ),
    ),
  );

  // Source selector & SFW category selector for Waifu.pics
  const sources = [
    { id: 'anilist', label: 'AniList' },
    { id: 'jikan', label: 'Jikan / MAL' },
    { id: 'waifu_pics', label: 'Waifu.pics SFW' },
  ];

  const categorySelect = state.swipeSource === 'waifu_pics'
    ? el('select', {
        className: 'select',
        style: 'width:auto; min-width:170px;',
        'aria-label': 'Catégorie SFW Waifu.pics',
        value: state.swipeCategory,
        onChange: (e) => ctx.loadSwipeDeck(state.swipeSource, e.target.value),
      },
        state.sfwCategories.map((cat) =>
          el('option', { value: cat, selected: cat === state.swipeCategory },
            cat.charAt(0).toUpperCase() + cat.slice(1),
          ),
        ),
      )
    : null;

  wrap.appendChild(
    el('div', { className: 'swipe-toolbar' },
      el('div', { className: 'segmented', role: 'group', 'aria-label': 'Source de cartes' },
        sources.map((s) =>
          el('button', {
            type: 'button',
            className: 'seg-btn',
            'aria-pressed': String(state.swipeSource === s.id),
            onClick: () => ctx.loadSwipeDeck(s.id, state.swipeCategory),
          }, s.label),
        ),
      ),
      categorySelect,
      el('button', {
        type: 'button',
        className: 'btn btn-secondary btn-sm',
        disabled: state.loadingSwipe,
        onClick: () => ctx.loadSwipeDeck(state.swipeSource, state.swipeCategory, true),
      }, icon('refresh', 14), 'Recharger la pile'),
    ),
  );

  if (state.swipeWarning) {
    wrap.appendChild(
      el('div', { className: 'notice-banner notice-banner--warn', role: 'status' },
        el('div', { className: 'notice-copy' },
          el('span', { className: 'notice-desc' }, state.swipeWarning),
        ),
      ),
    );
  }

  const remaining = state.swipeDeck.slice(state.swipeIndex);
  const current = remaining[0];

  const stage = el('div', { className: 'swipe-stage' });

  if (state.loadingSwipe) {
    stage.appendChild(
      el('div', { className: 'deck-container' },
        el('div', { className: 'skeleton', style: 'width:100%; height:100%; border-radius:var(--radius-lg);' }),
      ),
    );
  } else if (!current) {
    stage.appendChild(
      el('div', { className: 'empty-state', style: 'width:100%; max-width:440px;' },
        el('h3', {}, 'Pile terminée'),
        el('p', { className: 'muted' }, 'Rechargez la source ou changez de fournisseur pour continuer.'),
        el('button', {
          type: 'button',
          className: 'btn btn-primary',
          onClick: () => ctx.loadSwipeDeck(state.swipeSource, state.swipeCategory, true),
        }, 'Recharger une nouvelle pile'),
      ),
    );
  } else {
    const deck = el('div', { className: 'deck-container', 'data-testid': 'swipe-deck' });
    const stack = remaining.slice(0, 3).reverse();

    stack.forEach((char, revIdx) => {
      const depth = stack.length - 1 - revIdx;
      const isTop = depth === 0;
      const cls = ['swipe-card'];
      if (depth === 1) cls.push('is-behind');
      if (depth >= 2) cls.push('is-far');

      const likeStamp = isTop ? el('div', { className: 'swipe-stamp swipe-stamp--like' }, "J'AIME") : null;
      const passStamp = isTop ? el('div', { className: 'swipe-stamp swipe-stamp--pass' }, 'PASSER') : null;
      const favStamp = isTop ? el('div', { className: 'swipe-stamp swipe-stamp--fav' }, 'FAVORI') : null;
      const neutralStamp = isTop ? el('div', { className: 'swipe-stamp swipe-stamp--neutral' }, 'NEUTRE') : null;

      const metaLine = [formatSourceLabel(char.source)];
      if (char.series) metaLine.push(char.series);
      if (typeof char.score === 'number') metaLine.push(`${char.score} %`);

      const card = el('article', {
        className: cls.join(' '),
        'aria-label': isTop ? `Carte active : ${char.name}` : undefined,
      },
        createSafeImg(char.imageUrl, char.name, 'swipe-card-img', char.charKey),
        el('div', { className: 'swipe-card-scrim', 'aria-hidden': 'true' }),
        likeStamp,
        passStamp,
        favStamp,
        neutralStamp,
        el('div', { className: 'swipe-card-info' },
          el('h2', { style: 'font-size:1.35rem; color:#ffffff;' }, char.name),
          el('div', { style: 'font-size:0.86rem; color:rgba(241,245,249,0.86);' }, metaLine.join(' · ')),
          char.reasons?.[0]
            ? el('p', { style: 'font-size:0.84rem; color:rgba(226,232,240,0.82); line-height:1.4;' }, char.reasons[0])
            : null,
          isTop
            ? el('div', { style: 'margin-top:6px;' },
                el('button', {
                  type: 'button',
                  className: 'btn btn-secondary btn-sm',
                  onPointerDown: (e) => e.stopPropagation(),
                  onClick: () => ctx.openDetail(char),
                }, 'Voir la fiche'),
              )
            : null,
        ),
      );

      if (isTop) {
        attachDragHandlers(card, {
          likeStamp,
          passStamp,
          favStamp,
          neutralStamp,
          onDecision: (action) => ctx.handleSwipeAction(action, char, card),
        });
      }

      deck.appendChild(card);
    });

    stage.appendChild(deck);

    // Accessible buttons matching arrow shortcuts
    stage.appendChild(
      el('div', { className: 'swipe-controls', role: 'group', 'aria-label': 'Actions de swipe' },
        el('button', {
          type: 'button',
          className: 'swipe-action-btn swipe-action-btn--pass',
          'aria-label': 'Passer (flèche gauche)',
          onClick: () => ctx.handleSwipeAction('dislike', current),
        }, '← Passer'),
        el('button', {
          type: 'button',
          className: 'swipe-action-btn swipe-action-btn--neutral',
          'aria-label': 'Neutre (flèche bas)',
          onClick: () => ctx.handleSwipeAction('neutral', current),
        }, '↓ Neutre'),
        el('button', {
          type: 'button',
          className: 'swipe-action-btn swipe-action-btn--like',
          'aria-label': "J'aime (flèche droite)",
          onClick: () => ctx.handleSwipeAction('like', current),
        }, "→ J'aime"),
        el('button', {
          type: 'button',
          className: 'swipe-action-btn swipe-action-btn--fav',
          'aria-label': 'Favori (flèche haut)',
          onClick: () => ctx.handleSwipeAction('favorite', current),
        }, '↑ Favori'),
      ),
    );
  }

  const sidebar = el('aside', { className: 'swipe-sidebar' },
    el('h3', { style: 'font-size:1.05rem;' }, 'Raccourcis clavier'),
    el('div', { className: 'shortcut-list' },
      el('kbd', { className: 'kbd' }, '←'), el('span', {}, 'Passer (pénalité douce)'),
      el('kbd', { className: 'kbd' }, '↓'), el('span', {}, 'Neutre (sans pénalité)'),
      el('kbd', { className: 'kbd' }, '→'), el('span', {}, "J'aime (affine le profil)"),
      el('kbd', { className: 'kbd' }, '↑'), el('span', {}, 'Ajouter aux favoris'),
    ),
    el('hr', { style: 'border:none; border-top:1px solid var(--border); margin:4px 0;' }),
    el('div', { className: 'muted', style: 'font-size:0.86rem; display:flex; flex-direction:column; gap:6px;' },
      el('span', { className: 'tabular' },
        `Carte ${Math.min(state.swipeIndex + 1, state.swipeDeck.length)} / ${state.swipeDeck.length || 0}`,
      ),
      el('span', {},
        state.user
          ? 'Vos décisions sont enregistrées dans SQLite et ajustent immédiatement vos recommandations.'
          : 'Mode visiteur : parcourez la pile librement. Connectez Discord pour sauvegarder vos choix.',
      ),
    ),
  );

  wrap.appendChild(el('div', { className: 'swipe-layout' }, stage, sidebar));
  return wrap;
}

function attachDragHandlers(card, { likeStamp, passStamp, favStamp, neutralStamp, onDecision }) {
  let startX = 0;
  let startY = 0;
  let dx = 0;
  let dy = 0;
  let dragging = false;

  const resetVisuals = () => {
    card.classList.remove('is-dragging');
    card.style.transform = '';
    if (likeStamp) likeStamp.style.opacity = '0';
    if (passStamp) passStamp.style.opacity = '0';
    if (favStamp) favStamp.style.opacity = '0';
    if (neutralStamp) neutralStamp.style.opacity = '0';
  };

  card.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    dragging = true;
    startX = e.clientX;
    startY = e.clientY;
    dx = 0;
    dy = 0;
    card.setPointerCapture(e.pointerId);
    card.classList.add('is-dragging');
  });

  card.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    dx = e.clientX - startX;
    dy = e.clientY - startY;
    const rot = dx * 0.045;
    card.style.transform = `translate3d(${dx}px, ${dy}px, 0) rotate(${rot}deg)`;

    const ax = Math.abs(dx);
    const ay = Math.abs(dy);
    if (likeStamp) likeStamp.style.opacity = dx > 25 && ax >= ay ? String(Math.min(1, dx / 95)) : '0';
    if (passStamp) passStamp.style.opacity = dx < -25 && ax >= ay ? String(Math.min(1, -dx / 95)) : '0';
    if (favStamp) favStamp.style.opacity = dy < -25 && ay > ax ? String(Math.min(1, -dy / 95)) : '0';
    if (neutralStamp) neutralStamp.style.opacity = dy > 25 && ay > ax ? String(Math.min(1, dy / 95)) : '0';
  });

  const finish = () => {
    if (!dragging) return;
    dragging = false;
    const ax = Math.abs(dx);
    const ay = Math.abs(dy);
    if (ax > 90 && ax >= ay) {
      onDecision(dx > 0 ? 'like' : 'dislike');
    } else if (ay > 90 && ay > ax) {
      onDecision(dy < 0 ? 'favorite' : 'neutral');
    } else {
      resetVisuals();
    }
  };

  card.addEventListener('pointerup', finish);
  card.addEventListener('pointercancel', resetVisuals);
}
