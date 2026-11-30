/* Faceless player: draws a spec at any time t. No CSS animation and no clocks inside: renderAt(t) sets every moving style,
   so the same t always gives the same picture (the renderer screenshots frames; the app plays it live). */
(() => {
  'use strict';
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  const P = (t, at, dur) => (dur <= 0 ? (t >= at ? 1 : 0) : clamp((t - at) / dur));
  const outCubic = (p) => 1 - (1 - p) ** 3;
  const inOut = (p) => (p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2);
  const outBack = (p) => { const c = 0.85; return 1 + (c + 1) * (p - 1) ** 3 + c * (p - 1) ** 2; };
  const el = (tag, cls, parent, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    if (parent) parent.appendChild(e);
    return e;
  };

  const frame = document.getElementById('frame');
  const fit = document.getElementById('fit');
  let spec = null, th = null, U = 10, speed = 1, layers = [], scenes = [], captions = null, extras = [];

  // --- enter effects: one theme-wide way for things to arrive -------------------------------------------------------
  function enter(e, p, kind) {
    const k = kind || th.motion.enter;
    const q = outCubic(p), travel = (1 - q) * U;
    e.style.opacity = p >= 1 ? '' : String(k === 'draw' ? clamp(p * 6) : clamp(p * 1.8));
    let transform = '', clip = '';
    if (p < 1) {
      if (k === 'pop') transform = `translateY(${travel * 1.2}px) scale(${0.86 + 0.14 * outBack(p)})`;
      else if (k === 'slide') transform = `translateX(${-travel * 4.6}px)`;
      else if (k === 'draw') clip = `inset(-22% ${(1 - q) * 104 - 4}% -22% -4%)`;
      else if (k === 'rise') {
        transform = `translateY(${travel * 2.8}px)`;
        if (e.classList.contains('w')) clip = `inset(-22% -10% ${(1 - q) * 110 - 20}% -10%)`;
      }
    }
    e.style.transform = transform;
    e.style.clipPath = clip;
  }
  const D = (s) => s / speed; // durations shrink when a theme moves faster

  // Split text into word spans; returns the spans. Emphasis comes from the scene's words (em flag) when they match.
  function words(parent, text, emSet) {
    const out = [];
    String(text).split(/\s+/).filter(Boolean).forEach((w, i, all) => {
      const s = el('span', 'w', parent, w);
      if (i < all.length - 1) parent.appendChild(document.createTextNode(' ')); // the space stays outside, so a highlight hugs the word
      if (emSet && emSet.has(norm(w))) s.classList.add('em');
      out.push(s);
    });
    return out;
  }
  const norm = (w) => String(w).toLowerCase().replace(/[’]/g, "'").replace(/[^0-9a-z%]+/g, '');
  const sizeFor = (text, steps) => { const n = String(text).length; for (const [max, size] of steps) if (n <= max) return size; return steps[steps.length - 1][1]; };
  const kickerOf = (v, inner) => (v.kicker ? el('div', 'kicker', inner, v.kicker) : null);
  const fmt = (n, d) => Number(n).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });

  // --- scene builders: each returns draw(lt) where lt is seconds since the scene started --------------------------------
  const BUILD = {
    title(sc, inner) {
      const v = sc.visual, em = new Set(sc.words.filter((w) => w.em).map((w) => norm(w.w)));
      const kick = kickerOf(v, inner);
      const h = el('div', 'display big', inner);
      h.style.fontSize = `${sizeFor(v.text, [[14, 15], [26, 12], [44, 9.6], [70, 7.8], [999, 6.6]]) * U}px`;
      const ws = words(h, v.text, em);
      const rule = el('div', 'rule', inner);
      const stagger = D(Math.min(0.065, 0.38 / Math.max(ws.length - 1, 1)));
      return (lt) => {
        if (kick) enter(kick, P(lt, 0.05, D(0.4)));
        ws.forEach((w, i) => enter(w, P(lt, 0.12 + i * stagger, D(0.42))));
        const p = P(lt, 0.27 + (ws.length - 1) * stagger, D(0.5));
        rule.style.transform = `scaleX(${inOut(p)})`; rule.style.opacity = p > 0 ? '1' : '0';
      };
    },
    kinetic(sc, inner) {
      const v = sc.visual;
      const kick = kickerOf(v, inner);
      const icon = v.icon ? el('div', 'icon', inner, v.icon) : null;
      const box = el('div', 'display big', inner);
      if (v.text) { // fixed on-screen words, revealed in step with the voice
        box.style.fontSize = `${sizeFor(v.text, [[16, 13], [30, 10.4], [56, 8.4], [999, 6.8]]) * U}px`;
        const em = new Set(sc.words.filter((w) => w.em).map((w) => norm(w.w)));
        const ws = words(box, v.text, em);
        const a = sc.voice_start - sc.start, b = Math.max(sc.voice_end - sc.start, a + 0.6);
        return (lt) => {
          if (kick) enter(kick, P(lt, 0.05, D(0.4)));
          if (icon) enter(icon, P(lt, 0.05, D(0.45)), 'pop');
          ws.forEach((w, i) => enter(w, P(lt, a + (b - a) * 0.8 * i / ws.length - 0.05, D(0.3))));
        };
      }
      const chunks = sc.chunks.map((idx) => {
        const c = el('div', 'chunk', box);
        const text = idx.map((i) => sc.words[i].w).join(' ');
        c.style.fontSize = `${sizeFor(text, [[10, 14], [18, 11.4], [28, 9.4], [40, 8], [999, 6.8]]) * U}px`;
        const spans = idx.map((i, k) => {
          const s = el('span', 'w', c, sc.words[i].w);
          if (k < idx.length - 1) c.appendChild(document.createTextNode(' '));
          if (sc.words[i].em) s.classList.add('em');
          return { s, at: sc.words[i].s - sc.start };
        });
        return { c, spans, at: spans[0].at };
      });
      return (lt) => {
        if (kick) enter(kick, P(lt, 0.05, D(0.4)));
        if (icon) { enter(icon, P(lt, 0.05, D(0.45)), 'pop'); }
        let on = -1;
        chunks.forEach((ch, i) => { if (lt >= ch.at - 0.06) on = i; });
        if (on < 0 && chunks.length) on = 0;
        chunks.forEach((ch, i) => {
          ch.c.classList.toggle('on', i === on);
          if (i === on) ch.spans.forEach(({ s, at }) => enter(s, P(lt, at - 0.06, D(0.2)), th.motion.enter === 'draw' ? 'rise' : th.motion.enter));
        });
      };
    },
    list(sc, inner) { return rows(sc, inner, false); },
    steps(sc, inner) { return rows(sc, inner, true); },
    stat(sc, inner) {
      const v = sc.visual, at = v.at[0], d = v.decimals || 0;
      const kick = kickerOf(v, inner);
      const wrap = el('div', 'ringwrap', inner);
      const ns = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(ns, 'svg'); svg.setAttribute('viewBox', '0 0 100 100'); wrap.appendChild(svg);
      const track = document.createElementNS(ns, 'circle'); const ring = document.createElementNS(ns, 'circle');
      for (const [c, color, op] of [[track, 'var(--surface)', 1], [ring, 'var(--accent)', 1]]) {
        c.setAttribute('cx', 50); c.setAttribute('cy', 50); c.setAttribute('r', 45); c.setAttribute('fill', 'none');
        c.setAttribute('stroke', color); c.setAttribute('stroke-width', 4); c.setAttribute('stroke-linecap', 'round'); c.setAttribute('opacity', op); svg.appendChild(c);
      }
      const C = 2 * Math.PI * 45;
      const frac = v.suffix && v.suffix.trim() === '%' && v.value >= 0 && v.value <= 100 ? v.value / 100 : 1;
      const val = el('div', 'value', wrap);
      const label = el('div', 'label', inner, v.label);
      val.style.fontSize = `${sizeFor(`${v.prefix || ''}${fmt(v.value, d)}${v.suffix || ''}`, [[4, 17], [6, 14], [8, 11], [11, 8.6], [999, 6.8]]) * U}px`;
      return (lt) => {
        if (kick) enter(kick, P(lt, 0.05, D(0.4)));
        enter(wrap, P(lt, 0.05, D(0.45)), 'pop');
        const p = outCubic(P(lt, at, D(1.3)));
        val.textContent = `${v.prefix || ''}${fmt(v.value * p, d)}${v.suffix || ''}`;
        ring.setAttribute('stroke-dasharray', `${C * frac * p} ${C}`);
        enter(label, P(lt, at + D(0.5), D(0.45)));
      };
    },
    quote(sc, inner) {
      const v = sc.visual;
      const kick = kickerOf(v, inner);
      const mark = el('div', 'mark', inner, '“');
      const q = el('div', 'display qt', inner);
      q.style.fontSize = `${sizeFor(v.text, [[40, 8.4], [80, 6.8], [999, 5.6]]) * U}px`;
      const ws = words(q, v.text);
      const by = v.by ? el('div', 'by', inner, `— ${v.by}`) : null;
      const a = sc.voice_start - sc.start, b = Math.max(sc.voice_end - sc.start, a + 0.6);
      return (lt) => {
        if (kick) enter(kick, P(lt, 0.05, D(0.4)));
        enter(mark, P(lt, 0.05, D(0.5)), 'pop');
        ws.forEach((w, i) => enter(w, P(lt, a + (b - a) * 0.75 * i / ws.length, D(0.35)), 'fade'));
        if (by) enter(by, P(lt, a + (b - a) * 0.7, D(0.5)), 'fade');
      };
    },
    compare(sc, inner) {
      const v = sc.visual;
      const kick = kickerOf(v, inner);
      const cards = el('div', 'cards', inner);
      const mk = (side, cls) => {
        const c = el('div', `card ${cls}`, cards);
        const lab = el('div', 'lab', c, side.label);
        const strike = cls === 'left' ? el('div', 'strike', lab) : null;
        el('div', 'display txt', c, side.text);
        return { c, strike };
      };
      const L = mk(v.left, 'left'), R = mk(v.right, 'right');
      return (lt) => {
        if (kick) enter(kick, P(lt, 0.02, D(0.4)));
        enter(L.c, P(lt, v.at[0], D(0.45)));
        enter(R.c, P(lt, v.at[1], D(0.45)), th.motion.enter === 'draw' ? 'rise' : 'pop');
        const s = P(lt, v.at[1] + D(0.25), D(0.4));
        L.strike.style.transform = `scaleX(${inOut(s)})`;
        if (s > 0) L.c.style.opacity = String(1 - 0.45 * s);
      };
    },
    icon(sc, inner) {
      const v = sc.visual;
      const kick = kickerOf(v, inner);
      const g = el('div', 'glyph', inner);
      const pulse = el('div', 'pulse', g);
      el('span', '', g, v.icon);
      const txt = el('div', 'display txt', inner);
      txt.style.fontSize = `${sizeFor(v.text, [[18, 8.6], [36, 7], [999, 5.8]]) * U}px`;
      const em = new Set(sc.words.filter((w) => w.em).map((w) => norm(w.w)));
      const ws = words(txt, v.text, em);
      return (lt) => {
        if (kick) enter(kick, P(lt, 0.05, D(0.4)));
        enter(g, P(lt, 0.05, D(0.5)), 'pop');
        if (P(lt, 0.05, D(0.5)) >= 1) g.style.transform = `translateY(${Math.sin(lt * 2.2) * 1.2 * U}px) rotate(${Math.sin(lt * 1.3) * 3}deg)`;
        const cyc = ((lt * speed) % 1.8) / 1.8;
        pulse.style.transform = `scale(${0.7 + 0.6 * cyc})`; pulse.style.opacity = String((1 - cyc) * 0.5 * (lt > 0.3 ? 1 : 0));
        ws.forEach((w, i) => enter(w, P(lt, 0.4 + i * D(0.06), D(0.35))));
      };
    },
    chart(sc, inner) {
      const v = sc.visual, max = Math.max(...v.bars.map((b) => b.value), 1e-9);
      const kick = kickerOf(v, inner);
      const title = v.title ? el('div', 'display list-title', inner, v.title) : null;
      const bars = el('div', 'bars', inner);
      const items = v.bars.map((b) => {
        const row = el('div', `bar${b.value === max ? ' max' : ''}`, bars);
        const top = el('div', 'top', row); el('span', '', top, b.label); const num = el('span', 'num', top);
        const fill = el('div', 'fill', el('div', 'track', row));
        return { row, num, fill, b, dec: Number.isInteger(b.value) ? 0 : 1 };
      });
      return (lt) => {
        if (kick) enter(kick, P(lt, 0.02, D(0.4)));
        if (title) enter(title, P(lt, 0.05, D(0.45)));
        items.forEach((it, k) => {
          enter(it.row, P(lt, v.at[k] - 0.1, D(0.35)));
          const p = outCubic(P(lt, v.at[k], D(0.9)));
          it.fill.style.transform = `scaleX(${(it.b.value / max) * p})`;
          it.num.textContent = `${fmt(it.b.value * p, it.dec)}${v.unit ? (/^[%°]/.test(v.unit) ? '' : ' ') + v.unit : ''}`;
        });
      };
    },
    outro(sc, inner) {
      const v = sc.visual;
      const kick = kickerOf(v, inner);
      const txt = el('div', 'display big txt', inner);
      txt.style.fontSize = `${sizeFor(v.text, [[14, 12], [28, 9.6], [50, 7.6], [999, 6.2]]) * U}px`;
      const em = new Set(sc.words.filter((w) => w.em).map((w) => norm(w.w)));
      const ws = words(txt, v.text, em);
      const sub = v.sub ? el('div', 'sub', inner, v.sub) : null;
      const cta = spec.settings.watermark ? el('div', 'cta', inner, spec.settings.watermark) : null;
      return (lt) => {
        if (kick) enter(kick, P(lt, 0.05, D(0.4)));
        ws.forEach((w, i) => enter(w, P(lt, 0.1 + i * D(0.07), D(0.4))));
        if (sub) enter(sub, P(lt, 0.35 + ws.length * D(0.07), D(0.45)));
        if (cta) {
          enter(cta, P(lt, 0.6 + ws.length * D(0.07), D(0.45)), 'pop');
          if (P(lt, 0.6 + ws.length * D(0.07), D(0.45)) >= 1) cta.style.transform = `scale(${1 + 0.035 * Math.sin(lt * 4)})`;
        }
      };
    },
  };

  function rows(sc, inner, numbered) {
    const v = sc.visual;
    const kick = kickerOf(v, inner);
    const title = v.title ? el('div', 'display list-title', inner, v.title) : null;
    const box = el('div', 'rows', inner);
    const its = v.items.map((t, k) => {
      const r = el('div', 'row', box);
      const badge = el('div', 'badge', r, numbered ? String(k + 1) : String(k + 1));
      el('div', '', r, t);
      const line = numbered && k < v.items.length - 1 ? el('div', 'line', r) : null;
      return { r, badge, line };
    });
    return (lt) => {
      if (kick) enter(kick, P(lt, 0.02, D(0.4)));
      if (title) enter(title, P(lt, 0.05, D(0.45)));
      let current = -1;
      its.forEach((it, k) => { if (lt >= v.at[k]) current = k; });
      its.forEach((it, k) => {
        enter(it.r, P(lt, v.at[k], D(0.4)));
        if (lt >= v.at[k] + D(0.4)) it.r.style.opacity = numbered || k === current ? '1' : '0.62';
        if (it.line) {
          const next = v.at[k + 1] ?? v.at[k] + 1;
          const p = P(lt, v.at[k] + D(0.2), Math.max(next - v.at[k] - D(0.2), 0.2));
          it.line.style.height = `${it.r.offsetHeight - 9.6 * U + 1.6 * U * 2}px`;
          it.line.style.transform = `scaleY(${p})`;
        }
      });
    };
  }

  // --- backgrounds ----------------------------------------------------------------------------------------------------
  const svgNoise = 'url("data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><filter id="n"><feTurbulence type="fractalNoise" baseFrequency=".85" numOctaves="3" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 .5  0 0 0 0 .5  0 0 0 0 .5  0 0 0 1.4 -.2"/></filter><rect width="100%" height="100%" filter="url(#n)"/></svg>') + '")';
  // Horizontal travel, vertical travel, turn and tempo for each material. Travel is in short-side units.
  const BACKDROP_MOTION = {
    orbs: [3.6, 2.1, 2.4, 0.23],
    gradient: [1.4, 3.4, 0.8, 0.18],
    paper: [0.8, 1.4, 0.6, 0.18],
    shapes: [2.6, 2.8, 3.3, 0.30],
    film: [4.8, 0.8, 1.2, 0.22],
    chalk: [1.2, 0.8, 0.4, 0.16],
    grid: [2.1, 1.2, 0, 0.21],
    contour: [2.4, 2.3, 1.2, 0.22],
    telemetry: [1.6, 0.7, 0, 0.26],
    prism: [2.8, 1.4, 2.6, 0.27],
    fold: [1.2, 2.8, 1.0, 0.19],
  };

  function buildBackground(root) {
    const bg = th.background || {};
    const backdrop = el('div', `layer backdrop backdrop-${bg.style || 'solid'}`, root);
    const field = el('div', 'backdrop-field', backdrop);
    const detail = el('div', 'backdrop-detail', backdrop);
    if (bg.style === 'orbs' && bg.grid !== false) el('div', 'bg-grid', backdrop);
    if (bg.grain) {
      const grain = el('div', 'grain', backdrop);
      grain.style.backgroundImage = svgNoise;
      grain.style.opacity = String(bg.grain * 1.4);
    }
    if (bg.vignette) {
      const vignette = el('div', 'vignette', backdrop);
      vignette.style.background = `radial-gradient(ellipse at center, transparent 50%, rgba(0,0,0,${bg.vignette}) 100%)`;
    }

    const motion = BACKDROP_MOTION[bg.style];
    if (!motion) return () => {};
    const [travelX, travelY, turn, tempo] = motion;
    // Absolute time keeps the material continuous across scene boundaries and repeatable when seeking.
    return (t) => {
      const phase = t * speed * tempo;
      const x = Math.sin(phase) * travelX * U, y = Math.sin(phase * 0.64 + 0.5) * travelY * U;
      field.style.transform = `translate(${x}px, ${y}px) rotate(${Math.sin(phase) * turn}deg)`;
      detail.style.transform = `translate(${-x * 0.32}px, ${-y * 0.28}px)`;
    };
  }

  // --- captions ---------------------------------------------------------------------------------------------------------
  function buildCaptions(root) {
    const vertical = spec.size.h > spec.size.w;
    const cap = th.captions || {};
    const box = el('div', `captions cap-${cap.style || 'pill'}`, root);
    if (Number.isFinite(cap.bottom_pct)) box.style.bottom = `${cap.bottom_pct}%`;
    else if (cap.position === 'center') box.style.top = `${spec.size.h * (vertical ? 0.62 : 0.66)}px`;
    else box.style.bottom = `${spec.size.h * (vertical ? 0.2 : 0.07)}px`;
    const line = el('div', 'line', box);
    let shown = '';
    return (t) => {
      const sc = scenes.find((s) => t >= s.sc.start && t < s.sc.end);
      if (!sc || !sc.sc.captions || !sc.sc.words.length) { box.style.display = 'none'; return; }
      const ws = sc.sc.words, chunks = sc.capChunks;
      let ci = -1;
      chunks.forEach((c, i) => { if (t >= ws[c[0]].s - 0.05) ci = i; });
      const last = ci >= 0 ? ws[chunks[ci][chunks[ci].length - 1]] : null;
      if (ci < 0 || t > last.e + 0.45) { box.style.display = 'none'; return; }
      box.style.display = 'flex';
      const key = `${sc.sc.id}:${ci}`;
      if (shown !== key) {
        line.textContent = '';
        chunks[ci].forEach((i, k) => { el('span', 'cw', line, ws[i].w).dataset.i = i; if (k < chunks[ci].length - 1) line.appendChild(document.createTextNode(' ')); });
        shown = key;
      }
      let cur = -1; // the word being said: the last one that has started, until it ends
      chunks[ci].forEach((i) => { if (t >= ws[i].s - 0.03) cur = i; });
      if (cur >= 0 && t > ws[cur].e + 0.25) cur = -1;
      [...line.children].forEach((s) => s.classList.toggle('now', Number(s.dataset.i) === cur));
    };
  }

  // --- build -------------------------------------------------------------------------------------------------------------
  function build(s) {
    spec = s; th = s.theme; speed = (th.motion && th.motion.speed) || 1;
    const W = s.size.w, H = s.size.h, c = th.colors, f = th.fonts;
    U = Math.min(W, H) / 100;
    const vertical = H > W, landscape = W > H * 1.2;
    const vars = { '--W': `${W}px`, '--H': `${H}px`, '--u': `${U}px`, '--bg': c.bg, '--bg2': c.bg2, '--text': c.text, '--muted': c.muted,
      '--accent': c.accent, '--accent2': c.accent2, '--surface': c.surface, '--on-accent': c.on_accent || '#000',
      '--em-color': c.highlight || c.accent, '--cap-now': c.caption_now || c.accent,
      '--display': f.display, '--body': f.body, '--dw': f.display_weight || 800, '--bw': f.body_weight || 500,
      '--case': f.case === 'upper' ? 'uppercase' : 'none', '--track': f.tracking || '0',
      '--pad-t': `${H * (vertical ? 0.14 : 0.09)}px`, '--pad-b': `${H * (vertical ? 0.27 : 0.15)}px`, '--pad-x': `${W * (vertical ? 0.08 : 0.07)}px` };
    for (const [k, v] of Object.entries(vars)) frame.style.setProperty(k, v);
    frame.className = [landscape ? 'landscape' : '', th.motion.glow ? 'glow' : '', `em-${th.emphasis || 'color'}`].filter(Boolean).join(' ');
    frame.textContent = '';
    layers = [buildBackground(frame)];
    const stage = el('div', 'layer', frame);
    scenes = s.scenes.map((sc) => {
      const e = el('div', `scene ${sc.visual.type}`, stage);
      const inner = el('div', 'inner', e);
      const draw = BUILD[sc.visual.type](sc, inner);
      const capChunks = sc.chunks && sc.visual.type !== 'kinetic' ? sc.chunks : chunk(sc.words, (th.captions || {}).max_words || 3);
      return { sc, e, draw, capChunks };
    });
    extras = [];
    captions = buildCaptions(frame);
    if (th.chrome?.letterbox) { el('div', 'letterbox', frame).style.top = '0'; el('div', 'letterbox', frame).style.bottom = '0'; }
    if (th.chrome?.progress) { const p = el('div', 'progress', frame); extras.push((t) => { p.style.transform = `scaleX(${clamp(t / spec.duration)})`; }); }
    const overlayTop = H * (vertical ? 0.075 : th.chrome?.letterbox ? 0.062 : 0.045);
    if (th.logo) {
      const badge = el('div', 'brand-logo', frame);
      badge.style.top = `${overlayTop}px`;
      if (th.logo.tile) badge.style.background = th.logo.tile;
      const img = el('img', '', badge);
      img.alt = '';
      img.src = `../logos/${encodeURIComponent(th.logo.file)}`;
    }
    if (s.settings.watermark) {
      const w = el('div', th.logo ? 'watermark watermark-branded' : 'watermark', frame, s.settings.watermark);
      w.style.top = `${overlayTop}px`;
      extras.push((t) => { w.style.display = t >= spec.scenes[spec.scenes.length - 1].start ? 'none' : ''; });
    }

  }

  function chunk(words, max) {
    const out = []; let cur = [];
    words.forEach((w, i) => { cur.push(i); if (cur.length >= max || /[.!?;:]$/.test(w.w) || (/,$/.test(w.w) && cur.length >= 2)) { out.push(cur); cur = []; } });
    if (cur.length) out.push(cur);
    return out;
  }

  // Scene content settles after entry. The background provides continuity during the hold.
  function placeScene(s, i, t) {
    const sc = s.sc, k = th.motion.transition;
    const tr = k === 'cut' ? 0 : D(k === 'wipe' ? 0.5 : 0.38);
    const first = i === 0, last = i === scenes.length - 1;
    const from = first ? -1 : sc.start - tr / 2, to = last ? Infinity : sc.end + tr / 2;
    if (t < from || t >= to) { s.e.style.display = 'none'; return false; }
    s.e.style.display = 'block';
    const incoming = first ? 1 : inOut(P(t, from, tr));
    const outgoing = last ? 0 : inOut(P(t, to - tr, tr));
    let opacity = Math.min(incoming, 1 - outgoing), transform = '', clip = '';
    if (k === 'zoom') transform = `scale(${1 - 0.035 * (1 - incoming) + 0.055 * outgoing})`;
    else if (k === 'slide') transform = `translateX(${((1 - incoming) - outgoing) * 7 * U}px)`;
    else if (k === 'wipe') {
      const left = outgoing * 114, right = incoming * 114;
      clip = `polygon(${left}% 0, ${right}% 0, ${right - 14}% 100%, ${left - 14}% 100%)`;
      opacity = 1;
    }
    s.e.style.opacity = String(opacity);
    s.e.style.transform = transform;
    s.e.style.clipPath = clip;
    return true;
  }

  function renderAt(t) {
    if (!spec) return;
    t = clamp(t, 0, spec.duration);
    layers.forEach((d) => d(t));
    scenes.forEach((s, i) => { if (placeScene(s, i, t)) s.draw(t - s.sc.start); });
    captions(t);
    extras.forEach((d) => d(t));
  }

  // Fonts come from faceless/fonts/ (next to this folder), so renders never depend on the network or on what is installed.
  const loaded = new Set();
  async function loadFonts(faces) {
    const missing = [];
    await Promise.all((faces || []).map(async (f) => {
      const key = `${f.family}|${f.file}`;
      if (loaded.has(key)) return;
      try {
        const face = new FontFace(f.family, `url(../fonts/${encodeURIComponent(f.file)})`, { weight: f.weight, display: 'block' });
        document.fonts.add(await face.load());
        loaded.add(key);
      } catch { missing.push(f.family); }
    }));
    return missing;
  }
  window.__load = async (s) => {
    const missing = await loadFonts(s.theme.font_faces);
    build(s);
    const logo = frame.querySelector('.brand-logo img');
    await Promise.all([document.fonts.ready, logo?.decode()]);
    renderAt(0);
    return { duration: s.duration, missing_fonts: missing };
  };
  window.__render = (t) => { renderAt(t); return true; };

  // --- live mode (the app's preview): ?post=<id>, or ?spec=<url> -----------------------------------------------------------
  const q = new URLSearchParams(location.search);
  if (window.__capture || (!q.get('post') && !q.get('spec') && !q.get('embed'))) return;
  const msg = document.getElementById('msg');
  const say = (m) => { msg.hidden = !m; msg.textContent = m || ''; };
  const audio = new Audio(); audio.preload = 'auto';
  let playing = false, clock = 0, last = 0, hasAudio = false;
  const now = () => (hasAudio ? audio.currentTime : clock);
  const post = (m) => parent !== window && parent.postMessage({ type: 'faceless-time', ...m }, '*');
  function fitFrame() {
    if (!spec) return;
    const sc = Math.min(innerWidth / spec.size.w, innerHeight / spec.size.h);
    fit.style.transform = `translate(${(innerWidth - spec.size.w * sc) / 2}px, ${(innerHeight - spec.size.h * sc) / 2}px) scale(${sc})`;
  }
  function loop(ts) {
    if (playing && !hasAudio) { clock += (ts - (last || ts)) / 1000; if (clock >= spec.duration) { clock = spec.duration; playing = false; } }
    if (playing && hasAudio && audio.ended) playing = false;
    last = ts;
    renderAt(now());
    post({ t: now(), duration: spec.duration, playing, audio: hasAudio });
    requestAnimationFrame(loop);
  }
  async function load() {
    if (q.get('embed') && !q.get('post')) { post({ want: 'spec' }); return; } // the parent sends the spec with {cmd: 'load'}
    try {
      const url = q.get('spec') || `/api/posts/${encodeURIComponent(q.get('post'))}/faceless/spec`;
      const r = await fetch(url, { cache: 'no-store' });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || 'Could not load the video');
      await window.__load(data);
      hasAudio = !!data.narration_url && q.get('mute') !== '1';
      if (hasAudio) audio.src = data.narration_url;
      say(''); fitFrame();
      const t0 = q.has('t') ? Number(q.get('t')) || 0 : posterTime(data); clock = t0; if (hasAudio) audio.currentTime = t0;
      post({ t: t0, duration: data.duration, playing: false, audio: hasAudio, ready: true });
    } catch (e) { say(e.message); }
  }
  // Open on a moment where the hook is already on screen, not on frame 0 (which is only the background).
  const posterTime = (sp) => { const f = sp.scenes[0]; return f ? Math.max(0, Math.min(f.start + 1.4, f.end - 0.15)) : 0; };
  const play = () => { if (!spec) return; if (now() >= spec.duration - 0.05) seek(0); playing = true; last = 0; if (hasAudio) audio.play().catch(() => { hasAudio = false; }); };
  const pause = () => { playing = false; audio.pause(); };
  const seek = (t) => { clock = clamp(t, 0, spec ? spec.duration : 0); if (hasAudio) audio.currentTime = clock; };
  addEventListener('message', (e) => {
    const m = e.data || {};
    if (m.type !== 'faceless') return;
    if (m.cmd === 'play') play(); else if (m.cmd === 'pause') pause(); else if (m.cmd === 'seek') seek(Number(m.t) || 0);
    else if (m.cmd === 'reload') { const t = now(); pause(); load().then(() => seek(t)); }
    else if (m.cmd === 'load' && m.spec) { // a spec handed over directly: the theme editor's unsaved preview
      const t = now(), was = playing; pause();
      window.__load(m.spec).then(() => { say(''); hasAudio = false; fitFrame(); seek(t > 0 ? Math.min(t, m.spec.duration) : posterTime(m.spec)); if (was || m.autoplay) play(); post({ t: now(), duration: m.spec.duration, playing, audio: false, ready: true }); })
        .catch((e) => say(e.message));
    }
  });
  addEventListener('resize', fitFrame);
  document.addEventListener('click', () => (playing ? pause() : play()));
  document.addEventListener('keydown', (e) => { if (e.code === 'Space') { e.preventDefault(); playing ? pause() : play(); } });
  const loop0 = (ts) => { if (spec) loop(ts); else requestAnimationFrame(loop0); };
  load().then(() => requestAnimationFrame(loop0));
})();
