"""JavaScript snippets injected into the demo pages (Chrome and Edge)."""

PICKER_BINDING = "__spotlitPicked"

# Enables hover outlining + click capture. Calls the exposed Playwright binding
# with the generated selector and element metadata.
PICKER_ENABLE_JS = r"""
(bindingName) => {
  if (window.__spotlitPicker) return true;

  const cssEscape = (v) => (window.CSS && CSS.escape ? CSS.escape(v) : String(v).replace(/[^a-zA-Z0-9_-]/g, '\\$&'));
  const attrValue = (v) => String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  const isUnique = (sel) => {
    try { return document.querySelectorAll(sel).length === 1; } catch (e) { return false; }
  };
  const looksGenerated = (v) => /^\d|[0-9a-f]{8,}|^(ember|react|radix|mui|headlessui)[-_:]|:r\w*:/i.test(v);

  const buildSelector = (el) => {
    const tag = el.tagName.toLowerCase();
    for (const attr of ['data-testid', 'data-test-id', 'data-test', 'data-cy', 'data-qa']) {
      const v = el.getAttribute(attr);
      if (v) {
        const sel = `[${attr}="${attrValue(v)}"]`;
        if (isUnique(sel)) return sel;
      }
    }
    if (el.id && !looksGenerated(el.id)) {
      const sel = `#${cssEscape(el.id)}`;
      if (isUnique(sel)) return sel;
    }
    const name = el.getAttribute('name');
    if (name) {
      const sel = `${tag}[name="${attrValue(name)}"]`;
      if (isUnique(sel)) return sel;
    }
    const aria = el.getAttribute('aria-label');
    if (aria) {
      const sel = `${tag}[aria-label="${attrValue(aria)}"]`;
      if (isUnique(sel)) return sel;
    }
    const placeholder = el.getAttribute('placeholder');
    if (placeholder) {
      const sel = `${tag}[placeholder="${attrValue(placeholder)}"]`;
      if (isUnique(sel)) return sel;
    }
    // Fallback: CSS path, anchored on the closest ancestor with a usable id.
    const parts = [];
    let node = el;
    while (node && node.nodeType === 1 && node !== document.documentElement) {
      const t = node.tagName.toLowerCase();
      if (node !== el && node.id && !looksGenerated(node.id)) {
        parts.unshift(`#${cssEscape(node.id)}`);
        break;
      }
      let part = t;
      const parent = node.parentElement;
      if (parent) {
        const sameTag = Array.from(parent.children).filter((c) => c.tagName === node.tagName);
        if (sameTag.length > 1) part += `:nth-of-type(${sameTag.indexOf(node) + 1})`;
      }
      parts.unshift(part);
      const candidate = parts.join(' > ');
      if (isUnique(candidate)) return candidate;
      node = parent;
    }
    return parts.join(' > ');
  };

  const labelFor = (el) => {
    if (el.labels && el.labels.length) return el.labels[0].innerText.trim();
    const labelledBy = el.getAttribute('aria-labelledby');
    if (labelledBy) {
      const ref = document.getElementById(labelledBy.split(' ')[0]);
      if (ref) return ref.innerText.trim();
    }
    return '';
  };

  // Only button-like inputs expose their value; never leak typed field contents.
  const buttonLike = (el) => el.tagName === 'INPUT' && ['button', 'submit', 'reset'].includes((el.type || '').toLowerCase());

  const metadata = (el) => ({
    tag: el.tagName.toLowerCase(),
    type: el.getAttribute('type') || '',
    id: el.id || '',
    name: el.getAttribute('name') || '',
    placeholder: el.getAttribute('placeholder') || '',
    ariaLabel: el.getAttribute('aria-label') || '',
    labelText: labelFor(el).slice(0, 80),
    text: (buttonLike(el) ? el.value || '' : el.innerText || '').trim().slice(0, 80),
    url: location.href,
  });

  const box = document.createElement('div');
  box.setAttribute('data-spotlit', 'picker');
  Object.assign(box.style, {
    position: 'fixed', pointerEvents: 'none', zIndex: '2147483647',
    outline: '2px dashed #3b82f6', outlineOffset: '1px', background: 'rgba(59,130,246,0.08)',
    borderRadius: '2px', display: 'none', transition: 'all 60ms ease-out',
  });
  const tip = document.createElement('div');
  tip.setAttribute('data-spotlit', 'picker');
  Object.assign(tip.style, {
    position: 'fixed', pointerEvents: 'none', zIndex: '2147483647', display: 'none',
    background: '#1e3a8a', color: '#fff', font: '600 11px/1.4 ui-monospace, Menlo, monospace',
    padding: '2px 6px', borderRadius: '4px', whiteSpace: 'nowrap', maxWidth: '420px',
    overflow: 'hidden', textOverflow: 'ellipsis', boxShadow: '0 2px 6px rgba(0,0,0,.3)',
  });
  document.documentElement.appendChild(box);
  document.documentElement.appendChild(tip);

  let current = null;
  const isOwn = (el) => el && el.closest && el.closest('[data-spotlit]');

  const onMove = (e) => {
    const el = e.target;
    if (!el || isOwn(el) || el === current) return;
    current = el;
    const r = el.getBoundingClientRect();
    Object.assign(box.style, { display: 'block', left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
    const t = el.tagName.toLowerCase();
    const extra = el.id ? `#${el.id}` : el.getAttribute('name') ? `[name=${el.getAttribute('name')}]` : '';
    tip.textContent = `${t}${extra}`;
    tip.style.display = 'block';
    tip.style.left = `${Math.max(0, r.left)}px`;
    tip.style.top = `${r.top > 22 ? r.top - 22 : r.bottom + 4}px`;
  };

  const block = (e) => {
    if (isOwn(e.target)) return;
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
  };

  const onClick = (e) => {
    if (isOwn(e.target)) return;
    block(e);
    const el = e.target;
    box.style.outline = '3px solid #22c55e';
    setTimeout(() => { box.style.outline = '2px dashed #3b82f6'; }, 350);
    try {
      window[bindingName]({ selector: buildSelector(el), meta: metadata(el) });
    } catch (err) {
      console.error('[spotlit] picker binding failed', err);
    }
  };

  const events = ['mousedown', 'mouseup', 'pointerdown', 'pointerup', 'submit', 'dblclick', 'auxclick'];
  document.addEventListener('mousemove', onMove, true);
  document.addEventListener('click', onClick, true);
  events.forEach((ev) => document.addEventListener(ev, block, true));
  document.documentElement.style.cursor = 'crosshair';
  // Iframes can't be picked; make clicks land on the iframe element so the picker swallows them.
  const frameGuard = document.createElement('style');
  frameGuard.textContent = 'iframe { pointer-events: none !important; }';
  document.documentElement.appendChild(frameGuard);

  window.__spotlitPicker = {
    disable() {
      document.removeEventListener('mousemove', onMove, true);
      document.removeEventListener('click', onClick, true);
      events.forEach((ev) => document.removeEventListener(ev, block, true));
      box.remove();
      tip.remove();
      frameGuard.remove();
      document.documentElement.style.cursor = '';
      delete window.__spotlitPicker;
    },
  };
  return true;
}
"""

PICKER_DISABLE_JS = r"""
() => { if (window.__spotlitPicker) window.__spotlitPicker.disable(); return true; }
"""

# Receives the target element (resolved by a Playwright locator) and draws a
# non-blocking spotlight ring + callout badge that follows the element.
SPOTLIGHT_JS = r"""
(el, opts) => {
  if (window.__spotlitSpotlight) window.__spotlitSpotlight.clear();

  el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });

  const ring = document.createElement('div');
  ring.setAttribute('data-spotlit', 'spotlight');
  Object.assign(ring.style, {
    position: 'fixed', pointerEvents: 'none', zIndex: '2147483646', borderRadius: '8px',
    boxShadow: '0 0 0 4px rgba(59, 130, 246, 0.85), 0 0 18px 6px rgba(59, 130, 246, 0.55), 0 0 0 9999px rgba(15, 23, 42, 0.45)',
    transition: 'left 120ms ease-out, top 120ms ease-out, width 120ms ease-out, height 120ms ease-out',
  });

  const badge = document.createElement('div');
  badge.setAttribute('data-spotlit', 'spotlight');
  Object.assign(badge.style, {
    position: 'fixed', pointerEvents: 'none', zIndex: '2147483647', maxWidth: '360px',
    background: '#0f172a', color: '#f8fafc', borderRadius: '10px', padding: '10px 14px',
    font: '14px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    boxShadow: '0 10px 30px rgba(0,0,0,.35)', border: '1px solid rgba(59,130,246,.7)',
  });
  const title = document.createElement('div');
  Object.assign(title.style, { fontWeight: '700', color: '#93c5fd', fontSize: '13px', letterSpacing: '.02em' });
  title.textContent = `Step ${opts.stepNumber}: ${opts.label || ''}`;
  badge.appendChild(title);
  if (opts.note) {
    const note = document.createElement('div');
    Object.assign(note.style, { marginTop: '4px', whiteSpace: 'pre-wrap' });
    note.textContent = opts.note;
    badge.appendChild(note);
  }

  document.documentElement.appendChild(ring);
  document.documentElement.appendChild(badge);

  const pad = 6;
  let raf = 0;
  const place = () => {
    if (!el.isConnected) { state.clear(); return; }
    const r = el.getBoundingClientRect();
    Object.assign(ring.style, {
      left: `${r.left - pad}px`, top: `${r.top - pad}px`,
      width: `${r.width + pad * 2}px`, height: `${r.height + pad * 2}px`,
    });
    const bw = badge.offsetWidth, bh = badge.offsetHeight;
    const vw = window.innerWidth, vh = window.innerHeight;
    let top = r.bottom + pad + 10;
    if (top + bh > vh - 8) top = r.top - pad - 10 - bh;
    if (top < 8) top = Math.min(vh - bh - 8, r.bottom + pad + 10);
    const left = Math.min(Math.max(8, r.left - pad), Math.max(8, vw - bw - 8));
    badge.style.top = `${top}px`;
    badge.style.left = `${left}px`;
    raf = requestAnimationFrame(place);
  };

  const state = {
    clear() {
      cancelAnimationFrame(raf);
      ring.remove();
      badge.remove();
      if (window.__spotlitSpotlight === state) delete window.__spotlitSpotlight;
    },
  };
  window.__spotlitSpotlight = state;
  place();
  return true;
}
"""

CLEAR_SPOTLIGHT_JS = r"""
() => {
  if (window.__spotlitSpotlight) window.__spotlitSpotlight.clear();
  document.querySelectorAll('[data-spotlit="spotlight"]').forEach((n) => n.remove());
  return true;
}
"""

# Ensures framework-controlled inputs (React/Angular/Vue) register the value.
DISPATCH_INPUT_EVENTS_JS = r"""
(el) => {
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  return true;
}
"""
