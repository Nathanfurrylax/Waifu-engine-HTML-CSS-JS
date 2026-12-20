// Strict safe DOM construction helpers — ZERO innerHTML anywhere.

const SVG_NS = 'http://www.w3.org/2000/svg';

export const FALLBACK_PORTRAITS = [
  '/src/assets/images/char_fallback_violet_1797798665264.jpg',
  '/src/assets/images/char_fallback_cyan_1797798666902.jpg',
  '/src/assets/images/char_fallback_dusk_1797798666140.jpg',
];

export function pickFallbackPortrait(seed = '') {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return FALLBACK_PORTRAITS[Math.abs(hash) % FALLBACK_PORTRAITS.length];
}

export function isSafeImageUrl(url) {
  if (!url || typeof url !== 'string') return false;
  if (url.startsWith('/src/assets/images/')) return true;
  try {
    return new URL(url).protocol === 'https:';
  } catch {
    return false;
  }
}

export function clear(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
}

export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  if (attrs && typeof attrs === 'object') {
    for (const [key, value] of Object.entries(attrs)) {
      if (value === null || value === undefined || value === false) continue;
      if (key === 'className') {
        node.className = String(value);
      } else if (key === 'dataset' && typeof value === 'object') {
        for (const [dk, dv] of Object.entries(value)) {
          if (dv !== undefined && dv !== null) node.dataset[dk] = String(dv);
        }
      } else if (key.startsWith('on') && typeof value === 'function') {
        node.addEventListener(key.slice(2).toLowerCase(), value);
      } else if (key === 'value' && ('value' in node)) {
        node.value = String(value);
      } else if (key === 'checked' && ('checked' in node)) {
        node.checked = Boolean(value);
      } else if (key === 'selected' && ('selected' in node)) {
        node.selected = Boolean(value);
      } else if (key === 'disabled' && ('disabled' in node)) {
        node.disabled = Boolean(value);
      } else if (value === true) {
        node.setAttribute(key, '');
      } else {
        node.setAttribute(key, String(value));
      }
    }
  }
  appendChildren(node, children);
  return node;
}

function appendChildren(parent, children) {
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    if (Array.isArray(child)) {
      appendChildren(parent, child);
    } else if (child instanceof Node) {
      parent.appendChild(child);
    } else {
      parent.appendChild(document.createTextNode(String(child)));
    }
  }
}

export function createSafeImg(url, alt, className, fallbackSeed = '') {
  const fallback = pickFallbackPortrait(fallbackSeed || alt);
  const src = isSafeImageUrl(url) ? url : fallback;
  const img = el('img', {
    className,
    src,
    alt: alt || 'Illustration de personnage',
    loading: 'lazy',
    referrerpolicy: 'no-referrer',
    decoding: 'async',
  });
  img.addEventListener('error', () => {
    if (img.dataset.fallbackApplied === '1') return;
    img.dataset.fallbackApplied = '1';
    img.src = fallback;
  });
  return img;
}

// Clean vector icon factory (createElementNS — zero innerHTML)
export function icon(name, size = 18) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.9');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');

  const paths = {
    discover: ['M12 3l1.9 5.8L20 10.5l-4.5 3.6 1.6 5.9L12 16.8 6.9 20l1.6-5.9L4 10.5l6.1-1.7z'],
    swipe: ['M7 4h10a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z', 'M9 11l3 3 3-3'],
    catalog: ['M4 4h6v6H4z', 'M14 4h6v6h-6z', 'M4 14h6v6H4z', 'M14 14h6v6h-6z'],
    heart: ['M12 20s-7-4.5-9-9a5 5 0 0 1 9-4 5 5 0 0 1 9 4c-2 4.5-9 9-9 9z'],
    profile: ['M20 21a8 8 0 0 0-16 0', 'M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z'],
    refresh: ['M21 12a9 9 0 1 1-3-6.7L21 8', 'M21 3v5h-5'],
    close: ['M18 6L6 18', 'M6 6l12 12'],
    check: ['M20 6L9 17l-5-5'],
    x: ['M18 6L6 18', 'M6 6l12 12'],
    search: ['M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16z', 'M21 21l-4.35-4.35'],
    external: ['M15 3h6v6', 'M10 14L21 3', 'M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6'],
    copy: ['M9 9h10v10H9z', 'M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1'],
    compare: ['M16 3h5v5', 'M8 21H3v-5', 'M21 3l-7 7', 'M3 21l7-7'],
  };

  for (const d of paths[name] || paths.discover) {
    const p = document.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', d);
    svg.appendChild(p);
  }
  return svg;
}

export function formatSourceLabel(source) {
  if (source === 'anilist') return 'AniList';
  if (source === 'jikan') return 'Jikan / MAL';
  if (source === 'waifu_pics') return 'Waifu.pics SFW';
  return source || 'Inconnue';
}

export function formatBucketLabel(bucket) {
  if (bucket === 'similarite_directe') return 'Similarité directe';
  if (bucket === 'decouverte_proche') return 'Découverte proche';
  if (bucket === 'exploration_libre') return 'Exploration libre';
  return 'Suggestion';
}
