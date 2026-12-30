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
function displayTimeline(days, walkPlaces = {}) {
    const positions = [];
    let offset = 0;
    const display = days.map(day => {
        const legs = [];
        for (let i = 0; i < day.legs.length; i++) {
            const leg = {...day.legs[i]};
            const start = i;
            if (leg.mode === 'walk') {
                const places = new Map();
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
                for (const part of day.legs.slice(start, i+1)) {
                    for (const [id, place] of Object.entries(walkPlaces[part.journey] || {})) {
                        places.set(id, place);
                    }
                }
                leg.places = [...places.values()];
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

// Use the original neighbours, even when the picker selects disjoint rides.
function stationActions(legs) {
    function boundary(a, b) {
        if (!a?.line || !b?.line || a.next === 'through') return null;
        if (a.next === 'transfer') return 'change';
        if (a.via.at(-1) !== b.via[0]) return null;
        // An independent return ride can follow an unrecorded visit.
        return a.line === b.line && b.via.slice(1).some(stop => a.via.slice(0, -1).includes(stop))
            ? 'visit' : 'change';
    }
    return legs.map((leg, i) => {
        if (!leg.line) return {};
        const before = legs[i-1], after = legs[i+1];
        const start = boundary(before, leg), end = boundary(leg, after);
        return {
            start: before?.mode === 'walk' || start === 'visit' ? 'entry' : start,
            end: after?.mode === 'walk' || end === 'visit' ? 'exit' : end
        };
    });
}

function serviceHeading(legs, i) {
    const previous = legs[i-1];
    const service = legs[i].service;
    return previous?.next === 'through' && previous.service?.name === service?.name
        ? undefined : service;
}

// Days and selections are sorted, with gaps removed.
function adjacentDay(days, selected, direction) {
    if (direction > 0) return days.find(ids => ids[0] > (selected.at(-1) ?? -1));
    return days.findLast(ids => ids.at(-1) < selected[0]);
}

function toggleSegments(selected, ids, checked) {
    const result = new Set(selected);
    for (const id of ids) {
        if (checked) result.add(id);
        else result.delete(id);
    }
    return [...result].sort((a, b) => a - b);
}

const symbols = {
    entry: ['Enter from walk', 'M12 3H20V21H12 M3 12H15 M10 7L15 12L10 17'],
    exit: ['Exit to walk', 'M12 3H4V21H12 M9 12H21 M16 7L21 12L16 17'],
    change: ['Change trains', 'M3 7H20L16 3 M21 17H4L8 21']
};

function walkTitle(leg) {
    const words = (leg.label || leg.journey.replaceAll('-', ' ')).split(' ');
    if (!words.includes('walk')) words.push('walk');
    return words.map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}

// Sum the recorded stretches independently, never across GPS gaps.
function walkDistance(parts) {
    let metres = 0;
    for (const points of parts) {
        for (let i = 1; i < points.length; i++) metres += points[i-1].distanceTo(points[i]);
    }
    if (!metres) return '';
    return metres < 1000 ? Math.round(metres) + ' m' : (metres / 1000).toFixed(1) + ' km';
}

function lineColor(id, line) {
    if (line.color) return line.color;
    let hash = 0;
    for (const ch of id) hash = (hash * 31 + ch.codePointAt(0)) >>> 0;
    return 'hsl(' + hash % 360 + ', 64%, 39%)';
}

function renderTrip({days: sourceDays, walkPlaces, lines, stops, shapes, language, credit, signs = {}}) {
    const {days, remap} = displayTimeline(sourceDays, walkPlaces);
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
    const prevDay = button('«', 'Previous day');
    const prev = button('←', 'Previous segment');
    const picker = element(toolbar, 'details');
    picker.className = 'trip-picker';
    const summary = element(picker, 'summary');
    const menu = element(picker, 'div');
    menu.className = 'trip-menu';
    const next = button('→', 'Next segment');
    const nextDay = button('»', 'Next day');
    function closePicker() {
        picker.open = false;
        summary.focus({preventScroll: true});
    }
    picker.onkeydown = event => { if (event.key === 'Escape') closePicker(); };
    document.addEventListener('pointerdown', event => {
        if (!picker.contains(event.target)) picker.open = false;
    });
    picker.onfocusout = event => {
        if (event.relatedTarget && !picker.contains(event.relatedTarget)) picker.open = false;
    };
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
    const actions = days.flatMap(day => stationActions(day.legs));
    const expand = ids => [...new Set(ids.flatMap(i => rides[i]))]
        .filter(i => legs[i].mode !== 'gap').sort((a,b) => a-b);
    const colors = Object.fromEntries(Object.entries(lines).map(([id, line]) => [id, lineColor(id, line)]));
    const options = [];
    const dayGroups = [];
    function option(parent, label, ids, divider = false) {
        ids = expand(ids);
        const item = element(parent, 'div');
        item.className = divider ? 'trip-choice trip-day' : 'trip-choice';
        const check = ids.length ? element(item, 'input') : null;
        if (check) {
            check.type = 'checkbox';
            check.setAttribute('aria-label', 'Include ' + label);
            check.onchange = () => show(toggleSegments(selectedIds, ids, check.checked));
        }
        const select = element(item, 'button', label);
        select.type = 'button';
        select.onclick = () => { closePicker(); show(ids); };
        options.push({ids, label, check});
    }
    option(menu, 'Whole trip', []);
    for (const day of days) {
        const group = element(menu, 'div');
        const ids = expand(day.legs.map(leg => legs.indexOf(leg)));
        if (!ids.length) continue;
        dayGroups.push(ids);
        option(group, day.date, ids, true);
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
    const distances = legs.map((leg, i) => leg.mode === 'walk' && paths[i]
        ? walkDistance(paths[i].getLatLngs()) : '');

    function walkRow(row, leg, distance) {
        row.className = 'trip-walk';
        const heading = element(row, 'strong');
        const icon = element(heading, 'span');
        icon.setAttribute('aria-hidden', 'true');
        icon.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">' +
            '<circle cx="14" cy="3.5" r="1.9" fill="currentColor" stroke="none"/>' +
            '<path d="M5 12L7 8L12 7L16 11L20 12M12 7L10 13L15 16L17 22M10 13L8 18L4 21"/></svg>';
        heading.append(walkTitle(leg));
        if (distance) {
            const length = element(row, 'span', '≈ ' + distance);
            length.title = 'Length of mapped walking tracks, excluding gaps';
        }
        if (!leg.places.length) return;
        const list = element(row, 'section');
        list.lang = language;
        function placeName(parent, place) {
            const name = element(parent, 'span', place.name);
            name.title = place.en || '';
            if (place.confidence === 'inferred') element(name, 'small', ' (inferred)');
        }
        leg.places.slice(0, 2).forEach((place, n) => {
            if (n) list.append(' · ');
            placeName(list, place);
        });
        if (leg.places.length > 2) {
            const more = element(list, 'details');
            const toggle = element(more, 'summary', '+' + (leg.places.length - 2) + ' more');
            more.ontoggle = () => {
                toggle.textContent = more.open ? 'Show less' : '+' + (leg.places.length - 2) + ' more';
            };
            for (const place of leg.places.slice(2)) placeName(more, place);
        }
    }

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
    const icons = new Map();
    function pictogram(parent, action) {
        if (!action) return;
        const [title, path] = symbols[action];
        const icon = element(parent, 'span');
        icon.className = 'trip-action trip-' + action;
        icon.title = title;
        icon.setAttribute('role', 'img');
        icon.setAttribute('aria-label', title);
        icon.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' +
            path + '" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/></svg>';
        return icon;
    }
    function prepareLabels(events) {
        icons.clear();
        labels.replaceChildren();
        entries.length = 0;
        for (const [id, roles] of events) {
            if (markers.has(id)) icons.set(id, [...roles].map(role => pictogram(labels, role)));
        }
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
        const throughStops = new Set();
        for (const i of selectedIds) {
            const leg = legs[i];
            if (!leg.line) continue;
            if (leg.next === 'through') throughStops.add(leg.via.at(-1));
            if (paths[i]) {
                const points = paths[i].getLatLngs()[0];
                const candidates = [0.5, 0.33, 0.67, 0.15, 0.85].map(f => points[Math.floor(points.length*f)]);
                addLabel([leg.line], lines[leg.line].name, false, candidates);
            }
            for (const stop of leg.via) {
                if (!stopsToLabel.has(stop)) stopsToLabel.set(stop, new Map());
                stopsToLabel.get(stop).set(lines[leg.line].operator, leg.line);
            }
        }
        // Prioritise shared interchanges over intermediate stops.
        for (const [id, companies] of [...stopsToLabel].sort((a, b) => b[1].size - a[1].size)) {
            const marker = markers.get(id);
            if (marker) addLabel(throughStops.has(id) && !events.has(id) ? [] : companies.values(),
                stops[id].name, true, [marker.getLatLng()]);
        }
        for (const entry of entries) {
            entry.w = entry.node.offsetWidth;
            entry.h = entry.node.offsetHeight;
        }
    }

    function drawLabels() {
        const placed = [];
        for (const [id, marker] of markers) {
            if (!map.hasLayer(marker)) continue;
            const {x, y} = map.latLngToContainerPoint(marker.getLatLng());
            const group = icons.get(id);
            const r = group ? 13 : 7;
            const halfWidth = group ? 12 * group.length : r;
            group?.forEach((icon, n) => {
                icon.style.transform = 'translate(' + (x-halfWidth+24*n) + 'px,' + (y-12) + 'px)';
            });
            placed.push({left: x-halfWidth, right: x+halfWidth, top: y-r, bottom: y+r});
        }
        const size = map.getSize();
        function place({node, points, w, h}) {
            for (const point of points) {
                const {x, y} = map.latLngToContainerPoint(point);
                if (x < 0 || y < 0 || x > size.x || y > size.y) continue;
                const positions = [
                    [x - w/2, y - h - 15], [x - w/2, y + 15],
                    [x + 15, y - h/2], [x - w - 15, y - h/2],
                    [x - w/2, y - h - 33], [x - w/2, y + 33],
                    [x - w, y - h - 15], [x, y + 15]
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
    prevDay.onclick = () => show(adjacentDay(dayGroups, selectedIds, -1) ?? []);
    nextDay.onclick = () => show(adjacentDay(dayGroups, selectedIds, 1) ?? []);

    function show(ids, animate = true) {
        ids = expand(ids);
        selectedIds = ids;
        prev.disabled = !ids.length;
        next.disabled = ids.at(-1) === segments.at(-1);
        prevDay.disabled = !ids.length;
        nextDay.disabled = !adjacentDay(dayGroups, ids, 1);
        const active = new Set(ids);
        let selectedLabel = ids.length ? null : 'Whole trip';
        for (const {ids: group, check, label} of options) {
            if (!check) continue;
            const count = group.filter(i => active.has(i)).length;
            check.checked = count === group.length;
            if (check.checked && count === ids.length) selectedLabel ??= label;
            check.indeterminate = count > 0 && !check.checked;
        }
        const count = new Set(ids.map(i => rides[i])).size;
        summary.textContent = selectedLabel ?? count + ' segments';
        info.replaceChildren();
        info.scrollTop = 0;
        const bounds = L.latLngBounds();
        const events = new Map();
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
            const service = serviceHeading(legs, i);
            if (service) {
                const heading = element(info, 'div', service.name);
                heading.className = 'trip-service';
                heading.lang = language;
                heading.title = service.en || '';
            }
            const row = element(info, 'div');
            if (leg.line) {
                const line = lines[leg.line];
                const via = leg.via.map(id => stops[id]);
                leg.via.forEach(id => stations.add(id));
                const label = element(row, 'strong');
                sign(label, leg.line, false);
                label.append(line.name);
                label.lang = language;
                label.title = line.en || '';
                const endpoints = element(row, 'span');
                endpoints.lang = language;
                const {start, end} = actions[i];
                for (const [stop, role] of [[leg.via[0], start], [leg.via.at(-1), end]]) {
                    if (!role) continue;
                    if (!events.has(stop)) events.set(stop, new Set());
                    events.get(stop).add(role);
                }
                if (start !== 'change' || !active.has(i-1)) pictogram(endpoints, start);
                sign(endpoints, leg.line, true);
                endpoints.append(via[0].name + ' → ' + via.at(-1).name);
                pictogram(endpoints, end);
                row.title = via.map(stop => stop.en || stop.name).join(' → ');
                if (leg.confidence !== 'confirmed') element(row, 'small', ' · ' + leg.confidence);
            } else if (leg.mode === 'walk') {
                walkRow(row, leg, distances[i]);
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
        prepareLabels(events);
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
