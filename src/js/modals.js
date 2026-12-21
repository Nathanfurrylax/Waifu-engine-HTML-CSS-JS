import { clear, createSafeImg, el, formatBucketLabel, formatSourceLabel, icon, isSafeImageUrl } from './dom.js';
import { api } from './api.js';
import { showToast } from './toast.js';

const TRAIT_LABELS = {
  personality: 'Personnalité',
  appearance: 'Apparence / style',
  archetype: 'Archétype',
  behavior: 'Comportement',
  universe: 'Univers / ambiance',
  role: 'Rôle narratif',
};

let activeCleanup = null;

export function closeModal() {
  const root = document.getElementById('modal-root');
  if (root) clear(root);
  if (activeCleanup) {
    activeCleanup();
    activeCleanup = null;
  }
}

function mountModal({ title, narrow = false, bodyNodes }) {
  closeModal();
  const root = document.getElementById('modal-root');
  if (!root) return;

  const prevFocus = document.activeElement;

  const onKeyDown = (e) => {
    if (e.key === 'Escape') closeModal();
  };
  document.addEventListener('keydown', onKeyDown);
  document.body.style.overflow = 'hidden';

  activeCleanup = () => {
    document.removeEventListener('keydown', onKeyDown);
    document.body.style.overflow = '';
    if (prevFocus && typeof prevFocus.focus === 'function') {
      prevFocus.focus();
    }
  };

  const closeBtn = el('button', {
    type: 'button',
    className: 'btn-icon',
    'aria-label': 'Fermer la fenêtre',
    onClick: closeModal,
  }, icon('close', 18));

  const dialog = el('div', {
    className: `modal-dialog${narrow ? ' modal-dialog--narrow' : ''}`,
    role: 'dialog',
    'aria-modal': 'true',
    'aria-label': title,
    onClick: (e) => e.stopPropagation(),
  },
    el('div', { className: 'modal-head' },
      el('h2', { style: 'font-size:1.2rem;' }, title),
      closeBtn,
    ),
    el('div', { className: 'modal-body' }, bodyNodes),
  );

  const backdrop = el('div', {
    className: 'modal-backdrop',
    onClick: closeModal,
  }, dialog);

  root.appendChild(backdrop);
  closeBtn.focus();
}

export async function openCharacterDetailModal(initialChar, ctx) {
  let char = initialChar;
  try {
    const res = await api.getCharacter(initialChar.charKey);
    if (res?.character) char = res.character;
  } catch {
    // Use initial data if network call fails
  }

  const state = {
    isFav: Boolean(char.userState?.isFavorite),
    rating: char.userState?.rating ?? null,
    feedback: char.userState?.feedback ?? null,
    showReport: false,
  };

  const container = el('div', { style: 'display:flex; flex-direction:column; gap:20px;' });

  const renderContent = () => {
    clear(container);

    const metaBits = [formatSourceLabel(char.source)];
    if (char.nativeName) metaBits.push(char.nativeName);
    if (char.series) metaBits.push(char.series);
    if (char.age) metaBits.push(`Âge : ${char.age}`);
    if (char.gender) metaBits.push(char.gender);

    const favButton = el('button', {
      type: 'button',
      className: `btn ${state.isFav ? 'btn-primary' : 'btn-secondary'}`,
      'aria-pressed': String(state.isFav),
      onClick: async () => {
        if (!ctx.isAuthenticated()) {
          showToast('Connectez-vous avec Discord pour enregistrer vos favoris.', 'info');
          return;
        }
        const next = !state.isFav;
        try {
          await api.setFavorite(char.charKey, next);
          state.isFav = next;
          char.userState = { ...(char.userState || {}), isFavorite: next };
          ctx.onMutated();
          showToast(next ? 'Ajouté aux favoris.' : 'Retiré des favoris.', 'success');
          renderContent();
        } catch (err) {
          showToast(err.message, 'error');
        }
      },
    }, icon('heart', 16), state.isFav ? 'Dans vos favoris' : 'Ajouter aux favoris');

    const feedbackOptions = [
      { id: 'like', label: "J'aime" },
      { id: 'neutral', label: 'Neutre' },
      { id: 'dislike', label: 'Pas fan' },
      { id: 'not_interested', label: 'Pas intéressé' },
    ];

    const feedbackRow = el('div', { className: 'segmented', role: 'group', 'aria-label': 'Retour utilisateur' },
      feedbackOptions.map((opt) =>
        el('button', {
          type: 'button',
          className: 'seg-btn',
          'aria-pressed': String(state.feedback === opt.id),
          onClick: async () => {
            if (!ctx.isAuthenticated()) {
              showToast('Connectez-vous avec Discord pour sauvegarder votre retour.', 'info');
              return;
            }
            try {
              await api.setFeedback(char.charKey, opt.id);
              state.feedback = opt.id;
              char.userState = { ...(char.userState || {}), feedback: opt.id };
              ctx.onMutated();
              showToast(`Feedback enregistré : ${opt.label}.`, 'success');
              renderContent();
            } catch (err) {
              showToast(err.message, 'error');
            }
          },
        }, opt.label),
      ),
    );

    const ratingButtons = [];
    for (let n = 1; n <= 10; n += 1) {
      ratingButtons.push(el('button', {
        type: 'button',
        className: 'rate-btn',
        'aria-pressed': String(state.rating === n),
        'aria-label': `Noter ${n} sur 10`,
        onClick: async () => {
          if (!ctx.isAuthenticated()) {
            showToast('Connectez-vous avec Discord pour attribuer une note.', 'info');
            return;
          }
          try {
            await api.setRating(char.charKey, n);
            state.rating = n;
            char.userState = { ...(char.userState || {}), rating: n };
            ctx.onMutated();
            showToast(`Note ${n}/10 enregistrée.`, 'success');
            renderContent();
          } catch (err) {
            showToast(err.message, 'error');
          }
        },
      }, String(n)));
    }

    const traitRows = Object.entries(TRAIT_LABELS).map(([axis, label]) => {
      const values = char.traits?.[axis] || [];
      return el('tr', {},
        el('th', { scope: 'row', style: 'color: var(--text); font-weight:500;' }, label),
        el('td', { className: values.length === 0 ? 'status-unknown' : '' },
          values.length > 0 ? values.join(', ') : 'Inconnu (non pénalisé)',
        ),
      );
    });

    const sourceLink = isSafeImageUrl(char.rawUrl)
      ? el('a', {
          href: char.rawUrl,
          target: '_blank',
          rel: 'noopener noreferrer',
          className: 'btn btn-ghost btn-sm',
        }, icon('external', 14), 'Voir la source')
      : null;

    const apiTags = Array.isArray(char.apiTags) ? char.apiTags : [];
    const apiTagRanks = char.apiTagRanks && typeof char.apiTagRanks === 'object' ? char.apiTagRanks : {};
    const predictedTags = Array.isArray(char.predictedTags) ? char.predictedTags : [];

    const apiTagsFormatted = apiTags.map((t) => {
      const r = apiTagRanks[t.toLowerCase()];
      return typeof r === 'number' ? `${t} (${r} %)` : t;
    });

    const apiTagsRow = el('div', { style: 'font-size:0.86rem; color: var(--text-muted); margin-top:6px;' },
      el('strong', { style: 'color: var(--text); font-weight:600;' }, 'Tags API vérifiés (pertinence source) : '),
      apiTagsFormatted.length > 0 ? apiTagsFormatted.join(' · ') : 'Aucun tag fourni par la source (non pénalisé)',
    );

    const predictedTagsRow = predictedTags.length > 0
      ? el('div', { style: 'display:flex; flex-direction:column; gap:4px; margin-top:8px;' },
          el('strong', { style: 'color: var(--text); font-size:0.86rem; font-weight:600;' },
            'Tags prédits (k-NN CSLS + PPMI + SVD + Lift) :',
          ),
          el('ul', { style: 'margin:0 0 0 18px; padding:0; color: var(--text-muted); font-size:0.84rem;' },
            predictedTags.map((pt) => {
              const stats = [`${pt.confidence} %`];
              if (typeof pt.lift === 'number') stats.push(`lift ${pt.lift}×`);
              if (typeof pt.pmi === 'number' && pt.pmi > 0) stats.push(`PPMI ${pt.pmi}`);
              if (typeof pt.svdScore === 'number' && pt.svdScore > 0) stats.push(`SVD ${pt.svdScore}`);
              const origin = pt.fromCharacters?.length ? ` · via ${pt.fromCharacters.join(', ')}` : '';
              const learned = pt.likelyLiked && typeof pt.learnedWeight === 'number'
                ? ` · poids appris +${pt.learnedWeight}`
                : '';
              return el('li', { style: 'margin-bottom:3px;' },
                `${pt.tag} (${stats.join(', ')})${origin}${learned}`,
              );
            }),
          ),
        )
      : el('div', { style: 'font-size:0.84rem; color: var(--text-subtle); margin-top:4px;' },
          'Tags prédits : aucun voisin similaire ou co-occurrence PPMI suffisante.',
        );

    const b = char.breakdown || {};
    const metricParts = [];
    if (typeof b.mlProbability === 'number') metricParts.push(`Régression L2 : ${b.mlProbability} %`);
    if (typeof b.rocchioScore === 'number') metricParts.push(`Rocchio : ${b.rocchioScore} %`);
    if (typeof b.traitScore === 'number') metricParts.push(`Axes 6D (IDF) : ${b.traitScore} %`);
    if (typeof b.tagScore === 'number') metricParts.push(`Tags API (IDF) : ${b.tagScore} %`);
    if (typeof b.latentScore === 'number') metricParts.push(`SVD latent : ${b.latentScore} %`);
    if (typeof b.textScore === 'number' && b.textScore > 0) metricParts.push(`BM25 / TF-IDF : ${b.textScore} %`);
    if (typeof b.noveltyScore === 'number' && !char.coldStart) metricParts.push(`Nouveauté : ${b.noveltyScore} %`);
    if (typeof b.ucbBonus === 'number' && b.ucbBonus > 0 && !char.coldStart) metricParts.push(`UCB : +${b.ucbBonus}`);

    const modelFactorsRow = char.modelFactors && (char.modelFactors.positive?.length || char.modelFactors.negative?.length)
      ? el('div', { style: 'font-size:0.82rem; color: var(--text-muted); margin-top:6px;' },
          char.modelFactors.positive?.length
            ? el('div', {},
                el('strong', { style: 'color: var(--accent); font-weight:600;' }, 'Poids positifs appris : '),
                char.modelFactors.positive.map((f) => `${f.label} (+${f.weight.toFixed(2)})`).join(' · '),
              )
            : null,
          char.modelFactors.negative?.length
            ? el('div', { style: 'margin-top:2px;' },
                el('strong', { style: 'color: var(--danger, #f87171); font-weight:600;' }, 'Freins appris : '),
                char.modelFactors.negative.map((f) => `${f.label} (${f.weight.toFixed(2)})`).join(' · '),
              )
            : null,
        )
      : null;

    const reasonsHeading = char.coldStart
      ? `Mode exploration (indice ${char.score ?? '—'}) · Aucun signal utilisateur enregistré`
      : `Compatibilité estimée : ${char.score ?? '—'} % · Confiance ${char.confidenceLabel || 'faible'} (${char.coverage ?? 0} % de couverture)`;

    const reasonsBlock = el('div', { style: 'display:flex; flex-direction:column; gap:6px;' },
      el('h3', { style: 'font-size:0.98rem;' }, reasonsHeading),
      el('p', { className: 'subtle', style: 'font-size:0.84rem;' },
        `Catégorie : ${formatBucketLabel(char.bucket)}${metricParts.length ? ` · ${metricParts.join(' · ')}` : ''}`,
      ),
      el('ul', { style: 'margin:4px 0 0 18px; padding:0; color: var(--text-muted); font-size:0.9rem;' },
        (char.reasons || []).map((r) => el('li', { style: 'margin-bottom:4px;' }, r)),
      ),
      apiTagsRow,
      predictedTagsRow,
      modelFactorsRow,
    );

    const reportToggle = el('button', {
      type: 'button',
      className: 'btn btn-ghost btn-sm',
      onClick: () => {
        state.showReport = !state.showReport;
        renderContent();
      },
    }, state.showReport ? 'Masquer le signalement' : 'Signaler une erreur ou un contenu');

    let reportForm = null;
    if (state.showReport) {
      const reasonSelect = el('select', { className: 'select', id: 'report-reason' },
        el('option', { value: 'Contenu inapproprié (non SFW)' }, 'Contenu inapproprié (non SFW)'),
        el('option', { value: 'Image cassée ou incorrecte' }, 'Image cassée ou incorrecte'),
        el('option', { value: 'Description erronée ou spoiler' }, 'Description erronée ou spoiler'),
        el('option', { value: 'Trait mal identifié' }, 'Trait mal identifié'),
      );
      const detailsArea = el('textarea', {
        className: 'textarea',
        id: 'report-details',
        placeholder: 'Précisions facultatives…',
      });

      reportForm = el('form', {
        style: 'display:flex; flex-direction:column; gap:10px; padding:16px; border:1px solid var(--border); border-radius:var(--radius-sm); background:var(--bg-soft);',
        onSubmit: async (e) => {
          e.preventDefault();
          if (!ctx.isAuthenticated()) {
            showToast('Connectez-vous avec Discord pour envoyer un signalement.', 'info');
            return;
          }
          try {
            await api.sendReport(char.charKey, reasonSelect.value, detailsArea.value);
            state.showReport = false;
            showToast('Signalement enregistré. Merci pour votre aide.', 'success');
            renderContent();
          } catch (err) {
            showToast(err.message, 'error');
          }
        },
      },
        el('label', { className: 'field-label', for: 'report-reason' }, 'Motif du signalement'),
        reasonSelect,
        el('label', { className: 'field-label', for: 'report-details' }, 'Détails'),
        detailsArea,
        el('div', { style: 'display:flex; justify-content:flex-end; gap:8px;' },
          el('button', { type: 'submit', className: 'btn btn-primary btn-sm' }, 'Envoyer'),
        ),
      );
    }

    container.appendChild(
      el('div', { className: 'detail-split' },
        createSafeImg(char.imageUrl, char.name, 'detail-img', char.charKey),
        el('div', { style: 'display:flex; flex-direction:column; gap:14px;' },
          el('div', { className: 'muted', style: 'font-size:0.86rem;' }, metaBits.join(' · ')),
          el('p', { style: 'font-size:0.93rem; line-height:1.6; color: var(--text); white-space: pre-line;' },
            char.description || 'Aucune biographie disponible depuis la source publique. Aucun trait n’a été inventé.',
          ),
          el('div', { style: 'display:flex; flex-wrap:wrap; gap:10px; align-items:center;' },
            favButton,
            sourceLink,
          ),
          el('div', { className: 'field-group' },
            el('span', { className: 'field-label' },
              state.rating ? `Votre note : ${state.rating} / 10` : 'Votre note (1 à 10)',
            ),
            el('div', { className: 'rating-strip', role: 'group', 'aria-label': 'Note de 1 à 10' }, ratingButtons),
          ),
          el('div', { className: 'field-group' },
            el('span', { className: 'field-label' }, 'Feedback'),
            feedbackRow,
          ),
        ),
      ),
    );

    container.appendChild(el('hr', { style: 'border:none; border-top:1px solid var(--border); margin:0;' }));
    container.appendChild(reasonsBlock);
    container.appendChild(
      el('div', { className: 'data-table-wrap' },
        el('table', { className: 'data-table' },
          el('thead', {},
            el('tr', {},
              el('th', { scope: 'col' }, 'Axe analysé'),
              el('th', { scope: 'col' }, 'Traits vérifiés'),
            ),
          ),
          el('tbody', {}, traitRows),
        ),
      ),
    );
    container.appendChild(
      el('div', { style: 'display:flex; flex-direction:column; gap:10px; align-items:flex-start;' },
        reportToggle,
        reportForm,
      ),
    );
  };

  renderContent();
  mountModal({ title: char.name, bodyNodes: [container] });
}

export function openComparisonModal(comparison) {
  const rows = comparison.rows.map((r) => {
    const statusClass = `status-${r.status}`;
    return el('tr', {},
      el('th', { scope: 'row', style: 'font-weight:500;' }, r.label),
      el('td', { className: r.leftValues.length === 0 ? 'status-unknown' : '' },
        r.leftValues.length > 0 ? r.leftValues.join(', ') : 'Inconnu (non pénalisé)',
      ),
      el('td', { className: r.rightValues.length === 0 ? 'status-unknown' : '' },
        r.rightValues.length > 0 ? r.rightValues.join(', ') : 'Inconnu (non pénalisé)',
      ),
      el('td', { className: statusClass }, r.statusLabel),
    );
  });

  mountModal({
    title: 'Comparaison côte à côte',
    bodyNodes: [
      el('div', { className: 'compare-header' },
        el('div', { className: 'compare-char' },
          createSafeImg(comparison.left.imageUrl, comparison.left.name, '', comparison.left.charKey),
          el('strong', {}, comparison.left.name),
          el('span', { className: 'subtle', style: 'font-size:0.82rem;' }, formatSourceLabel(comparison.left.source)),
        ),
        el('div', { className: 'compare-metrics' },
          el('span', { className: 'compare-pct tabular' }, `${comparison.similarityPercent} %`),
          el('span', { className: 'muted', style: 'font-size:0.82rem;' }, 'Similarité'),
          el('span', { className: 'subtle tabular', style: 'font-size:0.78rem;' },
            `Couverture : ${comparison.coveragePercent} %`,
          ),
        ),
        el('div', { className: 'compare-char' },
          createSafeImg(comparison.right.imageUrl, comparison.right.name, '', comparison.right.charKey),
          el('strong', {}, comparison.right.name),
          el('span', { className: 'subtle', style: 'font-size:0.82rem;' }, formatSourceLabel(comparison.right.source)),
        ),
      ),
      el('p', { className: 'muted', style: 'font-size:0.88rem; text-align:center;' }, comparison.note),
      comparison.sharedTraits.length > 0
        ? el('p', { style: 'font-size:0.88rem; text-align:center;' },
            `Traits communs : ${comparison.sharedTraits.join(' · ')}`,
          )
        : null,
      el('div', { className: 'data-table-wrap' },
        el('table', { className: 'data-table' },
          el('thead', {},
            el('tr', {},
              el('th', { scope: 'col' }, 'Axe'),
              el('th', { scope: 'col' }, comparison.left.name),
              el('th', { scope: 'col' }, comparison.right.name),
              el('th', { scope: 'col' }, 'Statut'),
            ),
          ),
          el('tbody', {}, rows),
        ),
      ),
    ],
  });
}

export function openRgpdDeleteModal(onConfirm) {
  mountModal({
    title: 'Supprimer définitivement votre compte (RGPD)',
    narrow: true,
    bodyNodes: [
      el('p', { className: 'muted', style: 'line-height:1.6;' },
        'Cette action supprime immédiatement de la base SQLite votre profil Discord, vos favoris, vos notes, votre historique de feedback, vos pondérations, vos préférences d’apparence, vos sessions et vos signalements. Cette opération est irréversible.',
      ),
      el('div', { style: 'display:flex; justify-content:flex-end; gap:10px;' },
        el('button', { type: 'button', className: 'btn btn-secondary', onClick: closeModal }, 'Annuler'),
        el('button', {
          type: 'button',
          className: 'btn btn-danger',
          onClick: async () => {
            await onConfirm();
            closeModal();
          },
        }, 'Confirmer la suppression RGPD'),
      ),
    ],
  });
}
