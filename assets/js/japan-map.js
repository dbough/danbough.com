/* Japan Video Map (/japan-map/).
   Routes live in the hash so every place has a shareable link:
     #/               all of Japan
     #/gifu           a prefecture
     #/gifu/takayama  a city, town or village
   Map data (assets/data/japan-map/) is pre-projected planar coordinates from
   jpn-atlas (GSI Global Map Japan 2016). Prefecture paths are in map units;
   municipality paths are in hundredths of a unit, drawn inside scale(0.01). */
(function () {
    'use strict';

    var DATA = '/assets/data/japan-map/';
    var SVGNS = 'http://www.w3.org/2000/svg';
    var JAPAN_VIEW = '160 0 500 470';
    var INSET = { x: 476, y: 374, w: 182, h: 94 };

    var REGIONS = [
        ['Hokkaido', '#c9d6dc'], ['Tohoku', '#d2dcc8'], ['Kanto', '#e4d3bf'], ['Chubu', '#dad6c0'],
        ['Kansai', '#e6cec6'], ['Chugoku', '#d6cedf'], ['Shikoku', '#ccddd5'], ['Kyushu and Okinawa', '#e2d9be']
    ];
    var REGION_COLOR = {};
    REGIONS.forEach(function (r) { REGION_COLOR[r[0]] = r[1]; });

    var LENSES = [
        { title: 'Walk with a local', desc: 'Street-level walks filmed by people who live there.', q: 'walk', color: '#2e4a6b',
          icon: 'M12 21s-6-5.3-6-10a6 6 0 0 1 12 0c0 4.7-6 10-6 10z M12 13a2 2 0 1 0 0-4 2 2 0 0 0 0 4z' },
        { title: 'First-time visitor', desc: 'Travel vlogs from people seeing it for the first time.', q: 'travel vlog', color: '#8a4a1f',
          icon: 'M4 8h3l2-3h6l2 3h3v11H4z M12 16a3 3 0 1 0 0-6 3 3 0 0 0 0 6z' },
        { title: 'What people eat', desc: 'Markets, local dishes and home cooking.', q: 'local food', color: '#9c3a2a',
          icon: 'M3 11h18a9 9 0 0 1-18 0z M8 4v4 M12 3v5 M16 4v4' },
        { title: 'History and culture', desc: 'Temples, castles, festivals and the stories behind them.', q: 'history culture', color: '#5b3b57',
          icon: 'M3 5c6 1.5 12 1.5 18 0 M5 9h14 M7 5.8V21 M17 5.8V21 M12 6.5V9' },
        { title: 'Seasons and landscape', desc: 'Mountains, coast, blossoms and snow.', q: 'nature scenery', color: '#3f5e34',
          icon: 'M2 20l7-12 4 6 3-4 6 10z' },
        { title: 'Daily life', desc: 'Living, working and raising a family there.', q: 'daily life living in', color: '#2f5f63',
          icon: 'M4 11l8-7 8 7 M6 10v10h12V10 M10 20v-5h4v5' }
    ];
    var LIST_LIMIT = 80;

    var $ = function (id) { return document.getElementById(id); };
    var el = {
        svg: $('jm-svg'), prefs: $('jm-prefs'), inset: $('jm-inset'), munis: $('jm-munis'),
        status: $('jm-status'), hint: $('jm-hint'), hover: $('jm-hover'), back: $('jm-back'), backLabel: $('jm-back-label'),
        viewJapan: $('jm-view-japan'), viewPlace: $('jm-view-place'), regions: $('jm-regions'),
        eyebrow: $('jm-eyebrow'), name: $('jm-place-name'), name2: $('jm-place-name-2'), ja: $('jm-place-ja'),
        facts: $('jm-facts'), lenses: $('jm-lenses'), muniBlock: $('jm-muni-block'),
        filter: $('jm-filter'), list: $('jm-list'), more: $('jm-more')
    };
    var crumb = function (k) { return document.querySelector('[data-crumb="' + k + '"]'); };
    var crumbSep = function (k) { return document.querySelector('[data-crumb-sep="' + k + '"]'); };

    var prefs = [], prefById = {}, prefBySlug = {};
    var muniCache = {};
    var route = { pref: null, muni: null };
    var baseTitle = document.title;

    function slugify(s) { return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); }
    function fmt(n) { return n > 0 ? n.toLocaleString('en-US') : 'Not listed'; }
    function svgEl(tag, attrs) {
        var n = document.createElementNS(SVGNS, tag);
        for (var k in attrs) n.setAttribute(k, attrs[k]);
        return n;
    }
    function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }
    function padBox(b, frac) {
        var p = Math.max(b[2], b[3]) * frac;
        return [b[0] - p, b[1] - p, b[2] + 2 * p, b[3] + 2 * p].join(' ');
    }
    function prefHref(p) { return '#/' + p.slug; }
    function muniHref(p, m) { return '#/' + p.slug + '/' + m.s; }
    function go(href) { if (location.hash !== href) location.hash = href; else render(); }

    function showHover(name, sub) {
        el.hover.textContent = name;
        if (sub) {
            var s = document.createElement('span');
            s.textContent = sub;
            if (/[^\x00-\x7f]/.test(sub)) s.lang = 'ja';
            el.hover.appendChild(s);
        }
        el.hover.hidden = false;
    }
    function hideHover() { el.hover.hidden = true; }

    function loadMunis(id) {
        if (muniCache[id]) return Promise.resolve(muniCache[id]);
        return fetch(DATA + id + '.json').then(function (r) {
            if (!r.ok) throw new Error('HTTP ' + r.status);
            return r.json();
        }).then(function (data) {
            var bySlug = {};
            data.munis.forEach(function (m) { bySlug[m.s] = m; });
            data.bySlug = bySlug;
            muniCache[id] = data;
            return data;
        });
    }

    /* ---------- Map drawing ---------- */

    function drawPrefs() {
        clear(el.prefs);
        clear(el.inset);
        var atJapan = !route.pref;
        prefs.forEach(function (p) {
            if (!atJapan && p === route.pref) return;
            var d = (!atJapan && p.dz) ? p.dz : p.d;
            var path = svgEl('path', { d: d, 'class': atJapan ? 'is-pref' : 'is-context' });
            if (atJapan) path.setAttribute('fill', REGION_COLOR[p.region]);
            path.addEventListener('mouseenter', function () { showHover(p.en, p.ja); });
            path.addEventListener('click', function () { go(prefHref(p)); });
            el.prefs.appendChild(path);
        });
        if (atJapan) {
            var ok = prefById['47'];
            var box = svgEl('rect', { x: INSET.x, y: INSET.y, width: INSET.w, height: INSET.h, rx: 4, 'class': 'jm-inset-box' });
            box.addEventListener('mouseenter', function () { showHover(ok.en, ok.ja); });
            box.addEventListener('click', function () { go(prefHref(ok)); });
            var label = svgEl('text', { x: INSET.x + 6, y: INSET.y + 12, 'class': 'jm-inset-label' });
            label.textContent = 'Okinawa (inset)';
            el.inset.appendChild(box);
            el.inset.appendChild(label);
        }
    }

    function drawMunis(p, data) {
        clear(el.munis);
        if (!data) return;
        data.munis.forEach(function (m) {
            var path = svgEl('path', { d: m.d, 'class': 'is-muni' + (m === route.muni ? ' is-selected' : '') });
            path.addEventListener('mouseenter', function () { showHover(m.n, m.k); });
            path.addEventListener('click', function () { go(muniHref(p, m)); });
            el.munis.appendChild(path);
        });
    }

    /* ---------- Side panel ---------- */

    function drawRegions() {
        clear(el.regions);
        REGIONS.forEach(function (r) {
            var wrap = document.createElement('div');
            var h = document.createElement('h3');
            h.className = 'jm-region__name';
            var sw = document.createElement('span');
            sw.className = 'jm-region__swatch';
            sw.style.background = r[1];
            h.appendChild(sw);
            h.appendChild(document.createTextNode(r[0]));
            var ul = document.createElement('ul');
            ul.className = 'jm-region__prefs';
            prefs.filter(function (p) { return p.region === r[0]; }).forEach(function (p) {
                var li = document.createElement('li');
                var a = document.createElement('a');
                a.className = 'jm-chip';
                a.href = prefHref(p);
                a.textContent = p.en;
                li.appendChild(a);
                ul.appendChild(li);
            });
            wrap.appendChild(h);
            wrap.appendChild(ul);
            el.regions.appendChild(wrap);
        });
    }

    function drawFacts(rows) {
        clear(el.facts);
        rows.forEach(function (r) {
            var div = document.createElement('div');
            var dt = document.createElement('dt');
            var dd = document.createElement('dd');
            dt.textContent = r[0];
            dd.textContent = r[1];
            div.appendChild(dt);
            div.appendChild(dd);
            el.facts.appendChild(div);
        });
    }

    function drawLenses(query, shape) {
        clear(el.lenses);
        LENSES.forEach(function (l) {
            var li = document.createElement('li');
            var a = document.createElement('a');
            a.className = 'jm-lens';
            a.href = 'https://www.youtube.com/results?search_query=' + encodeURIComponent(query + ' ' + l.q);
            a.target = '_blank';
            a.rel = 'noopener';
            a.setAttribute('aria-label', l.title + ': search YouTube (opens in a new tab)');

            var thumb = document.createElement('div');
            thumb.className = 'jm-lens__thumb';
            thumb.style.background = l.color;
            if (shape) {
                var s = svgEl('svg', { 'class': 'jm-lens__shape', viewBox: shape.box, preserveAspectRatio: 'xMidYMid meet', 'aria-hidden': 'true' });
                var g = svgEl('g', { transform: shape.tf });
                g.appendChild(svgEl('path', { d: shape.d }));
                s.appendChild(g);
                thumb.appendChild(s);
            }
            var icon = svgEl('svg', { 'class': 'jm-lens__icon', width: 22, height: 22, viewBox: '0 0 24 24', fill: 'none', stroke: '#ffffff',
                'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' });
            icon.appendChild(svgEl('path', { d: l.icon }));
            thumb.appendChild(icon);
            var play = document.createElement('span');
            play.className = 'jm-lens__play';
            var tri = svgEl('svg', { width: 14, height: 14, viewBox: '0 0 24 24', 'aria-hidden': 'true' });
            tri.appendChild(svgEl('path', { d: 'M7 4l14 8-14 8z', fill: '#1a1a1a' }));
            play.appendChild(tri);
            thumb.appendChild(play);

            var body = document.createElement('span');
            body.className = 'jm-lens__body';
            var t = document.createElement('span');
            t.className = 'jm-lens__title';
            t.textContent = l.title;
            var d = document.createElement('span');
            d.className = 'jm-lens__desc';
            d.textContent = l.desc;
            body.appendChild(t);
            body.appendChild(d);

            a.appendChild(thumb);
            a.appendChild(body);
            li.appendChild(a);
            el.lenses.appendChild(li);
        });
    }

    function drawList(p, data) {
        clear(el.list);
        var q = el.filter.value.trim().toLowerCase();
        var all = data.munis.filter(function (m) { return !q || m.n.toLowerCase().indexOf(q) !== -1; });
        all.slice(0, LIST_LIMIT).forEach(function (m) {
            var li = document.createElement('li');
            var a = document.createElement('a');
            a.href = muniHref(p, m);
            a.appendChild(document.createTextNode(m.n));
            var small = document.createElement('small');
            small.textContent = m.k + (m.pop > 0 ? ' · ' + fmt(m.pop) : '');
            a.appendChild(small);
            a.addEventListener('mouseenter', function () { showHover(m.n, m.k); });
            a.addEventListener('mouseleave', hideHover);
            li.appendChild(a);
            el.list.appendChild(li);
        });
        var extra = all.length - Math.min(all.length, LIST_LIMIT);
        el.more.hidden = extra <= 0;
        el.more.textContent = 'Showing the ' + LIST_LIMIT + ' largest. ' + extra + ' more: type a name to find them.';
        if (!all.length) {
            el.more.hidden = false;
            el.more.textContent = 'No places match that name.';
        }
    }

    /* ---------- Routing ---------- */

    function parseHash() {
        var parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
        return { pref: parts[0] ? prefBySlug[parts[0]] : null, muniSlug: parts[1] || null };
    }

    function render() {
        if (!prefs.length) return;
        var r = parseHash();
        var p = r.pref || null;
        hideHover();

        if (!p) {
            route = { pref: null, muni: null };
            finish(null, null);
            return;
        }
        var samePref = route.pref === p;
        route = { pref: p, muni: null };
        if (!samePref) el.filter.value = '';
        var cached = muniCache[p.id];
        if (cached) {
            route.muni = r.muniSlug ? (cached.bySlug[r.muniSlug] || null) : null;
            finish(p, cached);
            return;
        }
        finish(p, null);
        el.hint.textContent = 'Loading cities and towns…';
        loadMunis(p.id).then(function (data) {
            if (route.pref !== p) return;
            route.muni = r.muniSlug ? (data.bySlug[r.muniSlug] || null) : null;
            finish(p, data);
        }).catch(function () {
            el.hint.textContent = 'The cities and towns for ' + p.en + ' did not load. Reload the page to try again.';
        });
    }

    function finish(p, data) {
        var m = route.muni;
        drawPrefs();
        drawMunis(p, data);

        // Map view
        if (!p) {
            el.svg.setAttribute('viewBox', JAPAN_VIEW);
            el.svg.setAttribute('aria-label', 'Map of Japan by prefecture');
        } else if (m) {
            var b = m.bbox, size = Math.max(b[2], b[3], 1.4) * 2.8;
            el.svg.setAttribute('viewBox', [b[0] + b[2] / 2 - size / 2, b[1] + b[3] / 2 - size / 2, size, size].join(' '));
            el.svg.setAttribute('aria-label', 'Map of ' + m.n + ' and nearby places');
        } else {
            el.svg.setAttribute('viewBox', padBox(p.bbox, 0.1));
            el.svg.setAttribute('aria-label', 'Map of ' + p.en);
        }
        el.hint.textContent = !p ? 'Click a prefecture to zoom in. Okinawa is in the inset box.'
            : m ? 'Click any nearby place to move there.'
            : 'Click a city, town or village. Click a neighboring prefecture to jump there.';

        // Breadcrumbs and back link
        crumb('pref').hidden = crumbSep('pref').hidden = !p;
        crumb('muni').hidden = crumbSep('muni').hidden = !m;
        if (p) { crumb('pref').textContent = p.en; crumb('pref').href = prefHref(p); }
        if (m) crumb('muni').textContent = m.n;
        el.back.hidden = !p;
        el.back.href = m ? prefHref(p) : '#/';
        el.backLabel.textContent = m ? 'Back to ' + p.en : 'Back to Japan';

        // Panel
        el.viewJapan.hidden = !!p;
        el.viewPlace.hidden = !p;
        if (!p) {
            document.title = baseTitle;
            return;
        }
        var name = m ? m.n : p.en;
        document.title = name + ' · Japan Video Map';
        el.eyebrow.textContent = m ? m.k + ' in ' + p.en : p.region + ' region';
        el.name.textContent = name;
        el.name2.textContent = name;
        el.ja.textContent = m ? '' : p.ja;
        drawFacts(m ? [['Type', m.k], ['Population', fmt(m.pop)]]
            : [['Capital', p.capital], ['Municipalities on the map', String(p.count)]]);

        var shape = m ? { d: m.d, tf: 'scale(0.01)', box: padBox(m.bbox, 0.06) }
            : { d: p.dz || p.d, tf: 'scale(1)', box: padBox(p.bbox, 0.06) };
        drawLenses(m ? m.n + ' ' + p.en + ' Japan' : p.en + ' Japan', shape);

        el.muniBlock.hidden = !!m || !data;
        if (!m && data) drawList(p, data);
    }

    /* ---------- Start ---------- */

    el.svg.addEventListener('mouseleave', hideHover);
    el.filter.addEventListener('input', function () {
        if (route.pref && muniCache[route.pref.id]) drawList(route.pref, muniCache[route.pref.id]);
    });
    window.addEventListener('hashchange', function () {
        render();
        // After picking a place lower in the panel, bring the map back into view.
        var top = document.querySelector('.jm-map').getBoundingClientRect().top;
        if (top < 0) {
            var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
            document.querySelector('.jm__top').scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
        }
    });

    fetch(DATA + 'prefectures.json').then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
    }).then(function (data) {
        prefs = data.prefs;
        prefs.forEach(function (p) {
            p.slug = slugify(p.en);
            prefById[p.id] = p;
            prefBySlug[p.slug] = p;
        });
        el.status.hidden = true;
        drawRegions();
        render();
    }).catch(function () {
        el.status.textContent = 'The map did not load. Reload the page to try again.';
    });
})();
