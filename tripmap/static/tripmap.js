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

// Each leg keeps its own line and geometry, even across operator boundaries.
function rideGroups(legs) {
    const groups = [];
    legs.forEach((leg, i) => {
        const group = legs[i - 1]?.next === 'through' ? groups[i - 1] : [];
        group.push(i);
        groups.push(group);
    });
    return groups;
}

function rideLabel(line, leg, field = 'name') {
    return [line[field], leg.service?.[field]].filter(Boolean).join(' · ');
}

function lineColor(id, line) {
    if (line.color) return line.color;
    let hash = 0;
    for (const ch of id) hash = (hash * 31 + ch.codePointAt(0)) >>> 0;
    return 'hsl(' + hash % 360 + ', 64%, 39%)';
}

function renderTrip({days: sourceDays, lines, stops, shapes, language, credit, signs = {}}) {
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
    if (signs.credits) {
        const link = document.createElement('a');
        link.href = signs.credits;
        link.textContent = 'Symbols';
        map.attributionControl.addAttribution(link.outerHTML);
    }
    const legs = days.flatMap(day => day.legs);
    const rides = rideGroups(legs);
    const expand = ids => [...new Set(ids.flatMap(i => rides[i]))];
    const colors = Object.fromEntries(Object.entries(lines).map(([id, line]) => [id, lineColor(id, line)]));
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
            if (rides[parts[0]].length < parts.length) {
                for (const i of parts) {
                    if (rides[i][0] !== i) continue;
                    const names = rides[i].map(k => lines[legs[k].line]?.name || legs[k].id);
                    option(group, '↳ ' + names.join(' → '), rides[i]);
                }
            }
        }
    }
    const anchors = [...document.querySelectorAll('[data-trip-legs]')];
    for (const anchor of anchors) {
        const ids = expand(remap(JSON.parse(anchor.dataset.tripLegs)));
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
        path.bindTooltip(document.createTextNode(lines[leg.line]?.name || leg.label || leg.journey.replaceAll('-', ' ')));
        path.on('click', () => show([i]));
        overview.extend(path.getBounds());
        return path;
    });
    const markers = new Map();
    for (const [id, stop] of Object.entries(stops)) {
        if (!stop.point) continue;
        const [x,y] = stop.point;
        const marker = L.circleMarker([y,x], {radius: 5, weight: 3, color: '#253846', fillColor: '#fff', fillOpacity: 1});
        marker.bindTooltip(document.createTextNode([stop.name, stop.en].filter(Boolean).join(' · ')));
        markers.set(id, marker);
        overview.extend(marker.getLatLng());
    }

    function sign(parent, id, station) {
        const line = lines[id];
        const company = line.operatorCode || line.operator;
        const routeIcon = !station && signs.lines?.[id];
        const logo = routeIcon || signs.operators?.[line.operator];
        const badge = element(parent, 'span');
        const fallback = () => {
            badge.textContent = station ? company : line.code || company;
            badge.className = station || !line.code ? 'trip-company' : 'trip-code';
        };
        if (logo) {
            badge.className = 'trip-logo';
            const img = element(badge, 'img');
            img.alt = routeIcon ? line.code || line.name : line.operator;
            img.onerror = fallback;
            img.src = logo;
        } else fallback();
        if (line.mode === 'metro') badge.classList.add('trip-metro');
        badge.style.setProperty('--line', colors[id]);
        badge.title = line.operator;
    }

    // Build and measure each label once per selection. Reposition the same
    // nodes during flights so artwork stays loaded and fixed in screen pixels.
    const labels = element(canvas, 'div');
    labels.className = 'trip-labels';
    const entries = [];
    function prepareLabels() {
        labels.replaceChildren();
        entries.length = 0;
        function addLabel(ids, name, station, points) {
            const node = element(labels, 'div');
            node.lang = language;
            node.className = station ? 'trip-stop' : 'trip-line';
            for (const id of ids) {
                if (!station) node.style.setProperty('--line', colors[id]);
                sign(node, id, station);
            }
            node.append(name);
            entries.push({node, points});
        }
        const stopsToLabel = new Map();
        for (const i of selectedIds) {
            const leg = legs[i];
            if (!leg.line) continue;
            if (paths[i]) {
                const points = paths[i].getLatLngs()[0];
                const candidates = [0.5, 0.33, 0.67, 0.15, 0.85].map(f => points[Math.floor(points.length*f)]);
                addLabel([leg.line], rideLabel(lines[leg.line], leg), false, candidates);
            }
            for (const stop of leg.via) {
                if (!stopsToLabel.has(stop)) stopsToLabel.set(stop, new Map());
                stopsToLabel.get(stop).set(lines[leg.line].operator, leg.line);
            }
        }
        // Prioritise shared interchanges over intermediate stops.
        for (const [id, companies] of [...stopsToLabel].sort((a, b) => b[1].size - a[1].size)) {
            const marker = markers.get(id);
            if (marker) addLabel(companies.values(), stops[id].name, true, [marker.getLatLng()]);
        }
        for (const entry of entries) {
            entry.w = entry.node.offsetWidth;
            entry.h = entry.node.offsetHeight;
        }
    }

    function drawLabels() {
        if (!entries.length) return;
        const placed = [];
        for (const marker of markers.values()) {
            if (!map.hasLayer(marker)) continue;
            const {x, y} = map.latLngToContainerPoint(marker.getLatLng());
            placed.push({left: x-7, right: x+7, top: y-7, bottom: y+7});
        }
        const size = map.getSize();
        function place({node, points, w, h}) {
            for (const point of points) {
                const {x, y} = map.latLngToContainerPoint(point);
                if (x < 0 || y < 0 || x > size.x || y > size.y) continue;
                const positions = [
                    [x - w/2, y - h - 9], [x - w/2, y + 9],
                    [x + 10, y - h/2], [x - w - 10, y - h/2],
                    [x - w/2, y - h - 33], [x - w/2, y + 33],
                    [x - w, y - h - 9], [x, y + 9]
                ];
                for (const [preferred, top] of positions) {
                    const left = Math.max(4, Math.min(preferred, size.x - w - 4));
                    if (top < 3 || top + h > size.y - 32 || (left < 46 && top < 83)) continue;
                    if (placed.some(r => left < r.right && left + w > r.left &&
                        top < r.bottom && top + h > r.top)) continue;
                    node.style.visibility = 'visible';
                    node.style.transform = 'translate(' + left + 'px,' + top + 'px)';
                    placed.push({left: left-3, right: left+w+3, top: top-2, bottom: top+h+2});
                    return;
                }
            }
            node.style.visibility = 'hidden';
        }
        entries.forEach(place);
    }
    map.on('move moveend', drawLabels);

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
        ids = expand(ids);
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
                color: colors[leg.line] || (selected ? '#d21e35' : '#16647a'),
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
                const label = element(row, 'strong');
                sign(label, leg.line, false);
                label.append(rideLabel(line, leg));
                label.lang = language;
                label.title = rideLabel(line, leg, 'en');
                const endpoints = element(row, 'span');
                endpoints.lang = language;
                sign(endpoints, leg.line, true);
                endpoints.append(via[0].name + ' → ' + via.at(-1).name);
                row.title = via.map(stop => stop.en || stop.name).join(' → ');
                if (leg.confidence !== 'confirmed') element(row, 'small', ' · ' + leg.confidence);
                if (leg.next !== 'end') element(row, 'small', leg.next === 'through' ? ' · 直通' : ' · transfer');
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
        prepareLabels();
        if (map.getZoom() != null) drawLabels();
        const target = bounds.isValid() ? bounds : overview;
        const fit = {padding: [28, stations.size ? 52 : 26], maxZoom: 17};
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
