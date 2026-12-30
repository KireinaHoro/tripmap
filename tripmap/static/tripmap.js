'use strict';

const panel = document.querySelector('#trip-map');
if (panel) {
    fetch(panel.dataset.url).then(response => {
        if (!response.ok) throw Error(response.statusText);
        return response.json();
    }).then(renderTrip).catch(error => {
        console.error(error);
        panel.textContent = 'Trip map unavailable.';
    });
}

// Keep the source timeline intact for Markdown selectors. A walk may span
// several GPS recordings, with no evidence of a ride between them.
function displayTimeline(days) {
    const positions = [];
    let offset = 0;
    const display = days.map(day => {
        const legs = [];
        for (let i = 0; i < day.legs.length; i++) {
            const leg = {...day.legs[i]};
            const start = i;
            if (leg.mode === 'walk') {
                let label = leg.journey.split('-');
                while (i + 1 < day.legs.length) {
                    let j = i + 1;
                    while (day.legs[j]?.mode === 'gap') j++;
                    const next = day.legs[j];
                    if (next?.mode !== 'walk') break;
                    leg.parts ??= [leg.shape];
                    leg.parts.push(next.shape);
                    const words = next.journey.split('-');
                    const mismatch = label.findIndex((word, n) => word !== words[n]);
                    if (mismatch >= 0) label = label.slice(0, mismatch);
                    i = j;
                }
                if (leg.parts && label.includes('walk')) leg.label = label.join(' ');
            }
            for (let n = start; n <= i; n++) positions.push(offset + legs.length);
            legs.push(leg);
        }
        offset += legs.length;
        return {...day, legs};
    });
    return {days: display, remap: ids => [...new Set(ids.map(i => positions[i]))]};
}

function renderTrip({days: sourceDays, lines, stops, shapes, language, credit}) {
    const {days, remap} = displayTimeline(sourceDays);
    function element(parent, tag, text) {
        const node = document.createElement(tag);
        if (text) node.textContent = text;
        parent.append(node);
        return node;
    }
    panel.replaceChildren();
    const details = element(panel, 'details');
    details.open = true;
    element(details, 'summary', 'Trip map');
    const toolbar = element(details, 'div');
    toolbar.className = 'trip-toolbar';
    function button(symbol, label) {
        const node = element(toolbar, 'button', symbol);
        node.type = 'button';
        node.title = label;
        node.setAttribute('aria-label', label);
        return node;
    }
    const prev = button('←', 'Previous segment');
    const picker = element(toolbar, 'select');
    const next = button('→', 'Next segment');
    picker.setAttribute('aria-label', 'Explore a day, journey or segment');
    const canvas = element(details, 'div');
    canvas.className = 'trip-canvas';
    const info = element(details, 'div');
    info.className = 'trip-info';
    // Leaflet 1.9 scales the previous canvas bitmap throughout flyTo. Project
    // at the current fractional zoom before Canvas._update redraws the paths.
    const FlightCanvas = L.Canvas.extend({
        _onZoom(event) {
            if (!event.flyTo) return L.Canvas.prototype._onZoom.call(this, event);
            this._onZoomEnd();
            this._update();
        }
    });
    const map = L.map(canvas, {scrollWheelZoom: false, renderer: new FlightCanvas()});
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
    }).addTo(map);
    // Prefer the linked site credit when a shape supplies the same plain text.
    const siteCredit = document.createElement('template');
    siteCredit.innerHTML = credit || '';
    if (credit) map.attributionControl.addAttribution(credit);
    const legs = days.flatMap(day => day.legs);
    const options = new Map();
    function option(parent, label, ids) {
        const key = JSON.stringify(ids);
        if (!options.has(key)) {
            element(parent, 'option', label).value = key;
            options.set(key, ids);
        }
    }
    option(picker, 'Whole trip', []);
    for (const day of days) {
        const group = element(picker, 'optgroup');
        group.label = day.date;
        const ids = day.legs.map(leg => legs.indexOf(leg));
        if (new Set(day.legs.map(x => x.journey)).size > 1) option(group, day.date, ids);
        for (const journey of new Set(day.legs.filter(x => x.mode !== 'gap').map(x => x.journey))) {
            const parts = ids.filter(i => legs[i].journey === journey);
            option(group, legs[parts[0]].label || journey.replaceAll('-', ' '), parts);
            if (parts.length > 1) {
                for (const i of parts) {
                    const leg = legs[i];
                    option(group, '↳ ' + (lines[leg.line]?.name || leg.id), [i]);
                }
            }
        }
    }
    const anchors = [...document.querySelectorAll('[data-trip-legs]')];
    for (const anchor of anchors) {
        const ids = remap(JSON.parse(anchor.dataset.tripLegs));
        anchor.dataset.tripLegs = JSON.stringify(ids);
        option(picker, anchor.previousElementSibling?.textContent || 'Article section', ids);
    }

    const overview = L.latLngBounds();
    const paths = legs.map((leg, i) => {
        const parts = (leg.parts || [leg.shape]).filter(Boolean).map(id => shapes[id]);
        if (!parts.length) return null;
        const credits = new Set(parts.map(f => f.properties.attribution).filter(Boolean));
        credits.delete(siteCredit.content.textContent);
        // Leaflet treats nested paths as one layer without drawing across gaps.
        const paths = parts.map(f => f.geometry.coordinates.map(([x,y]) => [y,x]));
        const path = L.polyline(paths, {
            dashArray: leg.mode === 'walk' ? '5 4' : null,
            attribution: credits.size ? new Option([...credits].join(', ')).innerHTML : null
        }).addTo(map);
        path.bindTooltip(document.createTextNode(leg.label || leg.journey.replaceAll('-', ' ')));
        path.on('click', () => show([i]));
        overview.extend(path.getBounds());
        return path;
    });
    const markers = new Map();
    for (const [id, stop] of Object.entries(stops)) {
        if (!stop.point) continue;
        const [x,y] = stop.point;
        const marker = L.circleMarker([y,x], {radius: 5, weight: 3, color: '#c51e32', fillColor: '#fff', fillOpacity: 1});
        marker.bindTooltip(document.createTextNode([stop.name, stop.en].filter(Boolean).join(' · ')));
        markers.set(id, marker);
        overview.extend(marker.getLatLng());
    }

    const segments = legs.map((_, i) => i).filter(i => legs[i].mode !== 'gap');
    let selectedIds = [];
    function step(direction) {
        const edge = direction > 0 ? selectedIds.at(-1) ?? -1 : selectedIds[0] ?? 0;
        const target = direction > 0 ? segments.find(i => i > edge)
                                     : segments.findLast(i => i < edge);
        show(target === undefined ? [] : [target]);
    }
    prev.onclick = () => step(-1);
    next.onclick = () => step(1);

    function show(ids, animate = true) {
        selectedIds = ids;
        prev.disabled = !ids.length;
        next.disabled = ids.at(-1) === segments.at(-1);
        picker.value = JSON.stringify(ids);
        info.replaceChildren();
        info.scrollTop = 0;
        const bounds = L.latLngBounds();
        const active = new Set(ids);
        const stations = new Set();
        let missing = 0;
        legs.forEach((leg, i) => {
            const selected = active.has(i);
            paths[i]?.setStyle({
                color: selected ? '#d21e35' : '#16647a',
                opacity: !ids.length || selected ? 0.95 : 0.12,
                weight: selected ? 5 : 3
            });
            if (!selected || leg.mode === 'gap') return;
            if (paths[i]) {
                paths[i].bringToFront();
                bounds.extend(paths[i].getBounds());
            } else missing++;
            const row = element(info, 'div');
            if (leg.line) {
                const line = lines[leg.line];
                const via = leg.via.map(id => stops[id]);
                leg.via.forEach(id => stations.add(id));
                const label = element(row, 'strong', line.name);
                label.lang = language;
                label.title = line.en || '';
                element(row, 'span', ' ' + via[0].name + ' → ' + via.at(-1).name).lang = language;
                row.title = via.map(stop => stop.en || stop.name).join(' → ');
                if (leg.confidence !== 'confirmed') element(row, 'small', ' · ' + leg.confidence);
                if (leg.next !== 'end') element(row, 'small', ' · ' + leg.next);
            } else row.textContent = leg.label || leg.journey.replaceAll('-', ' ');
        });
        for (const [id, marker] of markers) {
            if (stations.has(id)) {
                marker.addTo(map);
                bounds.extend(marker.getLatLng());
            } else marker.remove();
        }
        if (!ids.length) {
            element(info, 'strong', days.length + ' days · ' + paths.filter(Boolean).length + ' mapped legs');
            element(info, 'div', legs.filter(l => l.line && !l.shape).length + ' transit legs without route geometry');
        } else if (!bounds.isValid()) {
            element(info, 'small', 'No mapped route for this section. Showing the trip overview.');
        } else if (missing) element(info, 'small', ids.every(i => !paths[i])
            ? 'Station locations only · track geometry unavailable.'
            : 'Some routes are not mapped yet.');
        const target = bounds.isValid() ? bounds : overview;
        const fit = {padding: [26, 26], maxZoom: 17};
        if (!target.isValid()) {
            map.fitWorld();
        } else if (animate && map.getZoom() != null &&
                   !matchMedia('(prefers-reduced-motion: reduce)').matches) {
            map.flyToBounds(target, {...fit, duration: 1.2});
        } else {
            map.fitBounds(target, {...fit, animate: false});
        }
    }
    picker.onchange = () => show(options.get(picker.value));
    details.ontoggle = () => {
        if (details.open) {
            map.invalidateSize();
            show(selectedIds, false);
        }
    };
    // Keep the inline footprint while a theme floats the map into its gutter.
    const origin = document.createElement('div');
    const space = document.createElement('div');
    panel.before(origin);
    panel.after(space);
    const gutter = () => getComputedStyle(panel).getPropertyValue('--trip-gutter').trim() === '1';
    let inlineHeight = 0;
    function dock(reset = false) {
        if (reset) {
            panel.classList.remove('trip-docked');
            space.style.height = '';
        }
        if (!panel.classList.contains('trip-docked')) inlineHeight = panel.offsetHeight;
        const shouldDock = gutter() && origin.getBoundingClientRect().top + inlineHeight < innerHeight * 0.25;
        panel.classList.toggle('trip-docked', shouldDock);
        space.style.height = shouldDock ? inlineHeight + 'px' : '';
    }
    new ResizeObserver(() => {
        if (!details.open || !canvas.clientWidth) return;
        map.invalidateSize({pan: false});
        show(selectedIds, false);
    }).observe(canvas);
    let current;
    function follow() {
        dock();
        const anchor = anchors.filter(a => a.getBoundingClientRect().top <= innerHeight * 0.55).pop() || null;
        if (current === anchor) return;
        current = anchor;
        show(anchor ? JSON.parse(anchor.dataset.tripLegs) : []);
    }
    addEventListener('scroll', follow, {passive: true});
    addEventListener('resize', () => { dock(true); follow(); });
    follow();
}
