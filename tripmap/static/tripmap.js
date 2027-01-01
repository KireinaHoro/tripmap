'use strict';

const panel = document.querySelector('#trip-map');
if (panel) {
    const {runtime = '/maplibre/maplibre-gl.mjs', style} = document.currentScript.dataset;
    async function json(url) {
        const response = await fetch(url);
        if (!response.ok) throw Error(response.statusText);
        return response.json();
    }
    Promise.all([json(panel.dataset.url), import(runtime),
        style && json(style).catch(error => console.warn('Using raster tiles', error))
    ]).then(args => renderTrip(...args)).catch(error => {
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
function stationActions(legs, visits = []) {
    function boundary(a, b) {
        if (!a?.line || !b?.line || a.next === 'through') return null;
        if (a.next === 'transfer') return 'change';
        if (a.via.at(-1) !== b.via[0]) return null;
        // A visit can end at a different stop on the return journey.
        if (visits.some(v => v.after === a.journey && v.before === b.journey)) return 'visit';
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

// The stack always shows both legs. The map may show just one direction.
function stackActions(legs, actions) {
    const result = actions.map(action => ({...action}));
    let previous;
    for (const [i, leg] of legs.entries()) {
        if (leg.mode === 'walk') continue;
        if (actions[i].start === 'entry' && actions[previous]?.end === 'exit' &&
            legs[previous].via.at(-1) === leg.via[0]) {
            result[previous].end = 'reentry';
            result[i].start = null;
        }
        previous = i;
    }
    return result;
}

function markerActions(roles) {
    if (!roles.has('entry') || !roles.has('exit')) return [...roles];
    return ['reentry', ...[...roles].filter(role => role !== 'entry' && role !== 'exit')];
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

function segmentTarget(segments, day, selected, direction) {
    // From a whole day, enter the day's sequence at the appropriate end.
    if (day && day.groups.length > 1 && selected.length === day.ids.length &&
        selected[0] === day.ids[0] && selected.at(-1) === day.ids.at(-1)) {
        return direction > 0 ? day.ids[0] : day.ids.at(-1);
    }
    return direction > 0 ? segments.find(i => i > (selected.at(-1) ?? -1))
                         : segments.findLast(i => i < selected[0]);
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
    reentry: ['Exit and re-enter', 'M13 3H21V21H13 M2 12H17 M6 8L2 12L6 16 M13 8L17 12L13 16'],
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

// Keep repeat visits distinct in the itinerary but draw one pin per venue.
function placeVisits(places) {
    const visits = new Map();
    const walkPlaces = Object.create(null);
    for (const [key, place] of Object.entries(places)) {
        for (const visit of place.visits) {
            const entry = {...visit, key, place};
            visits.set(visit.id, entry);
            if (visit.during) {
                walkPlaces[visit.during] ??= Object.create(null);
                walkPlaces[visit.during][visit.id] = entry;
            }
        }
    }
    return {visits, walkPlaces};
}

function indexVisits(visits, pages, remap, expand) {
    for (const visit of visits.values()) {
        visit.ids = expand(remap(visit.legs));
        const departure = visit.departure == null ? [] : expand(remap([visit.departure]));
        const lodging = visit.place.kind === 'lodging';
        const checkout = lodging && visit.before
            ? pages.find(day => day.ids.includes(departure[0] ?? visit.ids[0]))?.label : null;
        const anchors = visit.after || visit.before || visit.during
            ? new Set([...visit.ids, ...departure]) : new Set();
        visit.dates = [];
        visit.related = [];
        for (const day of pages) {
            if (day.label < visit.date || day.label > (checkout || visit.date)) continue;
            visit.dates.push(day.label);
            // A stay spans nights. A hotel change can put different lodgings
            // on the first and last segments of the same day.
            if (checkout && day.label > visit.date) anchors.add(day.ids[0]);
            if (checkout && day.label < checkout) anchors.add(day.ids.at(-1));
            visit.related.push(...day.ids.filter(i => anchors.has(i)));
        }
    }
}

function visibleVisits(visits, active, focus, pages = []) {
    const wholeDays = pages.filter(day => day.ids.every(i => active.has(i)));
    const visible = new Map();
    for (const visit of visits.values()) {
        if (!visit.place.point) continue;
        if (!active.size || visit.related.some(i => active.has(i)) ||
            wholeDays.some(day => visit.dates.includes(day.label))) {
            if (!visible.has(visit.key)) visible.set(visit.key, visit);
        }
    }
    if (focus?.place.point) visible.set(focus.key, focus);
    return [...visible.values()].sort((a,b) => Number(b === focus) - Number(a === focus));
}

// Only exact, site-declared aliases may replace extra route credits.
function coveredCredits(content) {
    const covered = new Set([content.textContent, '© OpenStreetMap contributors (ODbL)',
        '© OpenStreetMap contributors · ODbL']);
    for (const link of content.querySelectorAll('a[data-attribution]')) {
        covered.add(link.dataset.attribution);
    }
    return covered;
}

// Respond immediately to isolated clicks. During a burst keep the stack
// responsive and avoid requesting tiles for intermediate destinations.
function viewScheduler(stop, clock = window) {
    let pending, last = -Infinity;
    return (animate, render) => {
        clock.clearTimeout(pending);
        const now = clock.performance.now();
        const burst = animate && now - last < 180;
        last = animate ? now : -Infinity;
        if (burst) {
            stop();
            pending = clock.setTimeout(() => render(true), 180);
        } else render(false);
    };
}

function stationNames(name) {
    const stem = name.replace(/駅$/, '');
    return [stem, stem + '駅'];
}

// Shortbread station points lack IDs. Limit name-based feature state to
// trip stations, leaving distant namesakes in the normal basemap layer.
function stationLabels(style, stops) {
    const index = style.layers.findIndex(layer => layer.id === 'station-names');
    if (index < 0 || !stops.length) return null;
    const layer = style.layers[index];
    const source = layer.source, sourceLayer = layer['source-layer'];
    const tiles = style.sources[source];
    if (tiles.type !== 'vector' || tiles.promoteId) return null;
    tiles.promoteId = {[sourceLayer]: 'name'};
    const nearby = ['any', ...stops.map(({name, point}) => ['all',
        ['in', ['get', 'name'], ['literal', stationNames(name)]],
        ['<', ['distance', {type: 'Point', coordinates: point}], 300]])];
    const filter = rule => layer.filter ? ['all', layer.filter, rule] : rule;
    style.layers.splice(index, 1,
        {...layer, filter: filter(['!', nearby])},
        {...layer, id: 'trip-base-stations', filter: filter(nearby),
            paint: {...layer.paint, 'text-opacity': ['case',
                ['boolean', ['feature-state', 'replaced'], false], 0, layer.paint?.['text-opacity'] ?? 1]}});

    // Toggle paint in the same frame as HTML placement. Changing a filter
    // here would send tiles back to the workers for asynchronous layout.
    let previous = new Set();
    return (map, visible) => {
        if (!map.getLayer('trip-base-stations')) return;
        const next = new Set(visible.flatMap(stationNames));
        const update = (id, replaced) => map.setFeatureState({source, sourceLayer, id}, {replaced});
        for (const id of previous) if (!next.has(id)) update(id, false);
        for (const id of next) if (!previous.has(id)) update(id, true);
        previous = next;
    };
}

function renderTrip({days: sourceDays, places = {}, lines, stops, shapes, language, credit, signs = {}}, gl, base) {
    const {visits, walkPlaces} = placeVisits(places);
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
    const title = element(details, 'summary', 'Trip map');
    const dateLabel = element(title, 'span');
    dateLabel.className = 'trip-date-label';
    dateLabel.setAttribute('aria-live', 'polite');
    const navigation = element(details, 'div');
    navigation.className = 'trip-navigation';
    function control(parent, symbol, label) {
        const node = element(parent, 'button', symbol);
        node.type = 'button';
        node.title = label;
        node.setAttribute('aria-label', label);
        return node;
    }
    const prevDay = control(navigation, '«', 'Previous day');
    const dots = element(navigation, 'div');
    dots.className = 'trip-dots';
    dots.setAttribute('role', 'group');
    dots.setAttribute('aria-label', 'Trip days');
    const overviewButton = control(dots, 'All', 'Whole trip');
    overviewButton.onclick = () => show([]);
    const nextDay = control(navigation, '»', 'Next day');
    const hint = element(navigation, 'small', 'Ctrl-click or Cmd-click to select multiple days.');
    hint.id = 'trip-day-hint';
    dots.setAttribute('aria-describedby', hint.id);
    const layout = element(details, 'div');
    layout.className = 'trip-layout';
    const canvas = element(layout, 'div');
    canvas.className = 'trip-canvas';
    const stack = element(layout, 'div');
    stack.className = 'trip-stack';
    const bar = element(stack, 'div');
    bar.className = 'trip-stack-bar';
    const caption = element(bar, 'strong');
    const prev = control(bar, '↑', 'Previous segment');
    const next = control(bar, '↓', 'Next segment');
    const card = element(stack, 'div');
    card.className = 'trip-place-card';
    card.hidden = true;
    const info = element(stack, 'div');
    info.className = 'trip-info';
    const notice = element(stack, 'small');
    const attribution = [
        '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors · ODbL</a>'
    ];
    const siteCredit = document.createElement('template');
    siteCredit.innerHTML = credit || '';
    if (credit) attribution.push(credit);
    if (signs.credits) {
        const link = document.createElement('a');
        link.href = signs.credits;
        link.textContent = 'Symbols';
        attribution.push(link.outerHTML);
    }
    const covered = coveredCredits(siteCredit.content);
    const raster = {
        type: 'raster', tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
        tileSize: 256, maxzoom: 19
    };
    const paper = {id: 'trip-paper', type: 'raster', source: 'trip-raster',
        paint: {'raster-saturation': -.95, 'raster-contrast': -.28, 'raster-brightness-min': .2}};
    const style = base || {version: 8, sources: {'trip-raster': raster}, layers: [paper]};
    const legs = days.flatMap(day => day.legs);
    const rides = rideGroups(legs);
    const betweenRides = [...visits.values()].filter(v => v.after && v.before);
    const dailyActions = days.map(day => stationActions(day.legs, betweenRides));
    const actions = dailyActions.flat();
    const itineraryActions = days.flatMap((day, i) => stackActions(day.legs, dailyActions[i]));
    const expand = ids => [...new Set(ids.flatMap(i => rides[i]))]
        .filter(i => legs[i].mode !== 'gap').sort((a,b) => a-b);
    const colors = Object.fromEntries(Object.entries(lines).map(([id, line]) => [id, lineColor(id, line)]));
    const pages = [];
    let offset = 0;
    for (const day of days) {
        const ids = expand(day.legs.map((_, i) => offset + i));
        offset += day.legs.length;
        if (!ids.length) continue;
        const groups = ids.filter(i => rides[i][0] === i).map(i => rides[i]);
        pages.push({label: day.date, ids, groups});
    }
    const dayGroups = pages.map(day => day.ids);
    function rideName(ids) {
        const first = legs[ids[0]], last = legs[ids.at(-1)];
        if (first.mode === 'walk') return walkTitle(first);
        if (!first.line) return first.label || first.journey.replaceAll('-', ' ');
        return stops[first.via[0]].name + ' → ' + stops[last.via.at(-1)].name;
    }

    const dayButtons = pages.map(({label, ids}) => {
        const dot = control(dots, label.slice(-2), label);
        dot.className = 'trip-day-dot';
        dot.onclick = event => {
            const combine = event.ctrlKey || event.metaKey;
            const add = dot.getAttribute('aria-pressed') !== 'true';
            show(combine ? toggleSegments(selectedIds, ids, add) : ids);
        };
        return dot;
    });
    let currentDay;
    function updateDays(active, selectedDays) {
        overviewButton.setAttribute('aria-pressed', String(!active.size));
        pages.forEach(({ids}, i) => {
            const count = ids.filter(id => active.has(id)).length;
            const state = count === 0 ? 'false' : count === ids.length ? 'true' : 'mixed';
            dayButtons[i].setAttribute('aria-pressed', state);
            dayButtons[i].classList.toggle('trip-past', ids.at(-1) < selectedIds[0]);
        });
        dateLabel.textContent = selectedDays.length > 1 ? selectedDays.length + ' days'
            : selectedDays[0]?.label || 'Whole trip';
        dateLabel.title = selectedDays.map(day => day.label).join(', ');
    }
    const anchors = [...document.querySelectorAll('[data-trip-legs]')];
    for (const anchor of anchors) {
        const ids = expand(remap(JSON.parse(anchor.dataset.tripLegs)));
        anchor.dataset.tripLegs = JSON.stringify(ids);
    }

    for (const link of document.querySelectorAll('a[data-trip-visit]')) {
        link.addEventListener('click', event => {
            if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            details.open = true;
            // If the map isn't visible, let the article's scroll handler settle first.
            const box = panel.getBoundingClientRect();
            if (box.top < 0 || box.bottom > innerHeight) {
                panel.scrollIntoView({block: 'center', behavior: 'instant'});
                follow();
            }
            focusPlace(visits.get(link.dataset.tripVisit));
        });
    }

    const overview = new gl.LngLatBounds();
    indexVisits(visits, pages, remap, expand);
    const byLeg = new Map();
    const byDate = new Map();
    for (const visit of visits.values()) {
        const {point} = visit.place;
        if (point) overview.extend(point);
        const first = visit.ids[0];
        if (visit.during && legs[first]?.mode === 'walk') continue;
        const dated = first == null || !(visit.during || visit.after || visit.before);
        const index = dated ? byDate : byLeg;
        const key = dated ? visit.date : first;
        if (!index.has(key)) index.set(key, []);
        index.get(key).push(visit);
    }

    function focusPlace(visit) {
        show(visit.ids, true, true, visit);
    }

    function placeName(parent, visit) {
        const {place} = visit;
        const name = control(parent, place.name, [place.name, place.en].filter(Boolean).join(' · '));
        name.className = 'trip-place-name';
        name.dataset.visit = visit.id;
        name.lang = language;
        name.onclick = event => { event.stopPropagation(); focusPlace(visit); };
        if (visit.confidence === 'inferred') element(name, 'small', ' (inferred)');
    }

    function placeList(parent, list) {
        if (!list) return;
        const box = element(parent, 'div');
        box.className = 'trip-place-list';
        for (const visit of list) placeName(box, visit);
    }

    function placeCard(visit) {
        card.replaceChildren();
        card.hidden = !visit;
        if (!visit) return;
        const {place} = visit;
        const close = control(card, '×', 'Return to route');
        close.onclick = () => show(selectedIds);
        element(card, 'strong', place.name).lang = language;
        if (place.en) element(card, 'div', place.en);
        const meta = [visit.date, place.kind];
        if (visit.confidence === 'inferred') meta.push('inferred');
        if (!place.point) meta.push('location unavailable');
        element(card, 'small', meta.join(' · '));
        if (place.url) {
            const link = element(card, 'a', 'Website ↗');
            link.href = place.url;
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
        }
        if (place.visits.length > 1) {
            const others = element(card, 'div');
            for (const other of place.visits) {
                if (other.id === visit.id) continue;
                const button = control(others, other.date, 'Show visit on ' + other.date);
                button.className = 'trip-place-name';
                button.onclick = () => focusPlace(visits.get(other.id));
            }
        }
    }

    // Keep one immutable source. Selection changes only layer filters.
    const features = [], extraCredits = new Set();
    const paths = legs.map((leg, id) => {
        const parts = (leg.parts || [leg.shape]).filter(Boolean).map(key => shapes[key]);
        if (!parts.length) return null;
        const bounds = new gl.LngLatBounds();
        const coordinates = parts.map(({properties, geometry}) => {
            const text = properties.attribution;
            if (text && !covered.has(text)) extraCredits.add(text);
            for (const point of geometry.coordinates) bounds.extend(point);
            return geometry.coordinates;
        });
        overview.extend(bounds);
        features.push({type: 'Feature', id, geometry: {type: 'MultiLineString', coordinates},
            properties: {walk: leg.mode === 'walk', color: colors[leg.line] || null,
                title: lines[leg.line]?.name || leg.label || leg.journey.replaceAll('-', ' ')}});
        return {bounds, coordinates};
    });
    const distances = legs.map((leg, i) => leg.mode === 'walk' && paths[i]
        ? walkDistance(paths[i].coordinates.map(part => part.map(p => gl.LngLat.convert(p)))) : '');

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
        leg.places.slice(0, 2).forEach((place, n) => {
            if (n) list.append(' · ');
            placeName(list, place);
        });
        if (leg.places.length > 2) {
            const more = element(list, 'details');
            more.className = 'trip-walk-more';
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
        markers.set(id, stop.point);
        overview.extend(stop.point);
    }
    for (const text of extraCredits) attribution.push(new Option(text).innerHTML);
    const syncStations = stationLabels(style, [...markers.keys()].map(id => stops[id]));
    const fit = {padding: 32, maxZoom: 16};
    let map;
    try {
        map = new gl.Map({
            canvasContextAttributes: {powerPreference: 'low-power'},
            container: canvas, style, scrollZoom: false, dragRotate: false, pitchWithRotate: false,
            bounds: overview.isEmpty() ? undefined : overview, fitBoundsOptions: fit,
            pixelRatio: Math.min(devicePixelRatio, 1.5), attributionControl: false,
            fadeDuration: 0, maxZoom: 18, renderWorldCopies: false
        });
    } catch (error) {
        if (!(error instanceof gl.GPUInitializationError)) throw error;
        canvas.hidden = true;
        layout.classList.add('trip-list-only');
        notice.textContent = 'Map unavailable on this device. Showing the itinerary.';
    }

    let shown = new Set();
    function mountLayers() {
        let ready = false;
        map.touchZoomRotate.disableRotation();
        map.addControl(new gl.NavigationControl({showCompass: false}), 'top-left');
        map.addControl(new gl.AttributionControl({customAttribution: attribution}));
        const layers = [
            {id: 'trip-rides', walk: false, active: false},
            {id: 'trip-walks', walk: true, active: false},
            {id: 'trip-active-rides', walk: false, active: true},
            {id: 'trip-active-walks', walk: true, active: true}
        ];
        const routes = layers.map(layer => layer.id);
        const highlight = ids => {
            if (!ready) return;
            const selected = ['in', ['id'], ['literal', ids]];
            for (const {id, walk, active} of layers) {
                map.setFilter(id, ['all', ['==', ['get', 'walk'], walk],
                    active ? selected : ['!', selected]]);
                if (!active) map.setPaintProperty(id, 'line-opacity', ids.length ? .12 : .95);
            }
            map.getSource('trip-stops').setData({type: 'FeatureCollection',
                features: [...shown].map(id => ({type: 'Feature',
                    geometry: {type: 'Point', coordinates: markers.get(id)},
                    properties: {title: [stops[id].name, stops[id].en].filter(Boolean).join(' · ')}}))});
        };
        map.once('style.load', () => {
            map.addSource('trip-routes', {type: 'geojson', data: {type: 'FeatureCollection', features}});
            for (const {id, walk, active} of layers) {
                map.addLayer({id, type: 'line', source: 'trip-routes',
                    layout: {'line-join': 'round', 'line-cap': 'round'},
                    paint: walk
                        ? {'line-color': '#d21e35', 'line-width': 4, 'line-dasharray': [1.5, 1.6],
                           'line-opacity': .95}
                        : {'line-color': ['coalesce', ['get', 'color'], '#16647a'],
                           'line-width': active ? 5 : 3, 'line-opacity': .95}});
            }
            map.addSource('trip-stops', {type: 'geojson', data: {type: 'FeatureCollection', features: []}});
            map.addLayer({id: 'trip-stations', type: 'circle', source: 'trip-stops',
                paint: {'circle-radius': 5, 'circle-color': '#fff',
                    'circle-stroke-width': 3, 'circle-stroke-color': '#253846'}});
            ready = true;
            drawLabels();
            highlight(selectedIds);
        });
        // Preserve the journey and camera if the vector service is unavailable.
        let received = false, failures = 0;
        map.on('sourcedata', e => {
            if (e.sourceId === 'shortbread' && e.tile && e.tile.state === 'loaded') received = true;
        });
        map.on('error', e => {
            if (!base || received || e.sourceId !== 'shortbread' || ++failures < 2) {
                console.warn(e.error);
                return;
            }
            received = true;
            for (const layer of base.layers) if (layer.source === 'shortbread') map.removeLayer(layer.id);
            map.removeSource('shortbread');
            map.addSource('trip-raster', raster);
            map.addLayer(paper, ready ? routes[0] : undefined);
        });
        const tooltip = new gl.Popup({closeButton: false, closeOnClick: false, offset: 10});
        map.on('mousemove', e => {
            if (!ready) return;
            const hit = map.queryRenderedFeatures(e.point, {layers: [...routes, 'trip-stations']})[0];
            map.getCanvas().style.cursor = hit ? 'pointer' : '';
            if (!hit) return tooltip.remove();
            tooltip.setLngLat(e.lngLat);
            if (!tooltip.isOpen()) tooltip.addTo(map);
            tooltip.setText(hit.properties.title);
        });
        map.on('mouseout', () => tooltip.remove());
        map.on('click', e => {
            if (!ready) return;
            const hit = map.queryRenderedFeatures(e.point, {layers: routes})[0];
            if (hit) show([hit.id]);
        });
        return highlight;
    }
    const highlight = map && mountLayers();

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
            path + '" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/></svg>';
        return icon;
    }
    const pinPaths = {
        lodging: 'M3 20V5M3 16H21V20M3 12H21V16M7 9H10M14 12V7H19Q21 7 21 10V12',
        restaurant: 'M4 3V9Q4 12 8 12T12 9V3M8 3V21M19 3Q15 7 15 13H19M19 3V21',
        cafe: 'M3 8H17V14Q17 18 13 18H7Q3 18 3 14ZM17 9H20Q24 13 17 14M3 21H19M8 3V5M13 3V5',
        research: 'M9 3H15M10 3V10L4 20Q4 21 6 21H18Q20 21 20 20L14 10V3M8 14H16',
        park: 'M12 2L5 11H8L3 17H21L16 11H19ZM12 17V22',
        shrine: 'M2 4Q12 7 22 4M4 10H20M8 6L6 21M16 6L18 21M12 6V10',
        temple: 'M12 2V5M4 10L12 5L20 10ZM7 10V20M17 10V20M3 20H21M11 20V15H13V20',
        castle: 'M4 21V4H7V8H10V4H14V8H17V4H20V21ZM10 21V15Q12 12 14 15V21',
        museum: 'M2 9L12 3L22 9ZM5 12V18M12 12V18M19 12V18M2 21H22',
        shop: 'M4 8H20L21 21H3ZM8 10V6A4 4 0 0 1 16 6V10',
        onsen: 'M4 13C-5 23 29 23 20 13M7 3C3 7 11 9 7 13M12 3C8 7 16 9 12 13M17 3C13 7 21 9 17 13',
        viewpoint: 'M2 18L9 6L14 14L17 9L22 18ZM17 3H18',
        landmark: 'M12 22Q-2 6 12 3Q26 6 12 22ZM9 10A3 3 0 1 0 15 10A3 3 0 1 0 9 10'
    };
    const pins = [];
    function prepareLabels(events, visible) {
        pins.length = 0;
        icons.clear();
        labels.replaceChildren();
        entries.length = 0;
        for (const [id, roles] of events) {
            if (markers.has(id)) icons.set(id, markerActions(roles).map(role => pictogram(labels, role)));
        }
        function addLabel(ids, name, points, station = null) {
            const node = element(labels, 'div');
            node.lang = language;
            node.className = station ? 'trip-stop' : 'trip-line';
            for (const id of ids) {
                if (!station) node.style.setProperty('--line', colors[id]);
                sign(node, id, station);
            }
            node.append(name);
            entries.push({node, points, station});
        }
        for (const visit of visible) {
            const {place} = visit;
            const point = place.point;
            const leader = element(labels, 'span');
            leader.className = 'trip-pin-leader';
            const pin = control(labels, '', [place.name, place.en].filter(Boolean).join(' · '));
            pin.className = 'trip-pin trip-pin-' + place.kind;
            pin.dataset.visit = visit.id;
            pin.classList.toggle('trip-inferred', visit.confidence === 'inferred');
            pin.classList.toggle('trip-focus', visit === focusedVisit);
            pin.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' +
                (pinPaths[place.kind] || pinPaths.landmark) +
                '" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>';
            pin.addEventListener('click', e => e.stopPropagation());
            pin.onclick = () => focusPlace(visit);
            const label = element(labels, 'div', place.name);
            label.className = 'trip-place-label';
            label.lang = language;
            pins.push({pin, leader, node: label, points: [point], visit});
        }
        const stopsToLabel = new Map();
        const throughStops = new Set();
        for (const i of selectedIds) {
            const leg = legs[i];
            if (!leg.line) continue;
            if (leg.next === 'through') throughStops.add(leg.via.at(-1));
            if (paths[i]) {
                const points = paths[i].coordinates[0];
                const candidates = [0.5, 0.33, 0.67, 0.15, 0.85].map(f => points[Math.floor(points.length*f)]);
                addLabel([leg.line], lines[leg.line].name, candidates);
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
                stops[id].name, [marker], id);
        }
        for (const entry of [...entries, ...pins]) {
            entry.w = entry.node.offsetWidth;
            entry.h = entry.node.offsetHeight;
        }
    }

    // Query the placed symbols after tile layout, never during flight frames.
    const placeLayers = style.layers.filter(layer => layer.type === 'symbol' &&
        (layer.source === 'geography' || ['place_labels', 'water_polygons_labels']
            .includes(layer['source-layer']))).map(layer => layer.id);
    function settleLabels() {
        const layers = selectedIds.length ? [] : placeLayers.filter(id => map.getLayer(id));
        const credits = canvas.querySelector('.maplibregl-ctrl-attrib')?.getBoundingClientRect();
        const reserved = [];
        if (credits?.width) {
            const box = canvas.getBoundingClientRect();
            reserved.push({left: credits.left-box.left, right: credits.right-box.left,
                top: credits.top-box.top, bottom: credits.bottom-box.top});
        }
        drawLabels(layers, reserved);
    }
    function markerExtent(id) {
        const count = icons.get(id)?.length;
        return count ? [9 * count, 10] : [7, 7];
    }
    function drawLabels(layers = [], placed = []) {
        function coversPlace(left, top, right, bottom) {
            return layers.length > 0 && map.queryRenderedFeatures(
                [[left, top], [right, bottom]], {layers}).length > 0;
        }
        for (const [id, marker] of markers) {
            if (!shown.has(id)) continue;
            const {x, y} = map.project(marker);
            const group = icons.get(id);
            const [halfWidth, r] = markerExtent(id);
            group?.forEach((icon, n) => {
                icon.style.transform = 'translate(' + (x-halfWidth+18*n) + 'px,' + (y-9) + 'px)';
            });
            placed.push({left: x-halfWidth, right: x+halfWidth, top: y-r, bottom: y+r});
        }
        const size = {x: canvas.clientWidth, y: canvas.clientHeight};
        function place({node, points, w, h, station, offsetX = 0, offsetY = 0}) {
            for (const point of points) {
                const position = map.project(point);
                const x = position.x + offsetX, y = position.y + offsetY;
                if (x < 0 || y < 0 || x > size.x || y > size.y) continue;
                // Keep station names against the dot or the edge of its action icons.
                const [dx, dy] = station ? markerExtent(station).map(n => n + 1) : [15, 15];
                const positions = [
                    [x - w/2, y - h - dy], [x - w/2, y + dy],
                    [x + dx, y - h/2], [x - w - dx, y - h/2],
                    ...(station ? [[x, y - h - dy], [x - w, y + dy]]
                                : [[x - w/2, y - h - 33], [x - w/2, y + 33]]),
                    [x - w, y - h - dy], [x, y + dy]
                ];
                for (const [preferred, top] of positions) {
                    const left = Math.max(4, Math.min(preferred, size.x - w - 4));
                    if (top < 3 || top + h > size.y - 32 || (left < 46 && top < 83)) continue;
                    if (placed.some(r => left < r.right && left + w > r.left &&
                        top < r.bottom && top + h > r.top)) continue;
                    if (coversPlace(left, top, left+w, top+h)) continue;
                    node.style.visibility = 'visible';
                    node.style.transform = 'translate(' + left + 'px,' + top + 'px)';
                    placed.push({left: left-3, right: left+w+3, top: top-2, bottom: top+h+2});
                    return;
                }
            }
            node.style.visibility = 'hidden';
        }
        // In a selected area, point back to the venue when a station occupies its pixel.
        const offsets = [[0,0], [0,-28], [28,0], [-28,0], [0,28],
                         [24,-24], [-24,-24], [24,24], [-24,24]];
        for (const entry of pins) {
            const {pin, points, visit, node, leader} = entry;
            const {x, y} = map.project(points[0]);
            pin.hidden = leader.hidden = true;
            node.style.visibility = 'hidden';
            if (x < 0 || y < 0 || x > size.x || y > size.y) continue;
            // Only displace an overview pin to clear a place name. Keep
            // clustered venues collapsed instead of fanning out every pin.
            const avoidName = coversPlace(x-14, y-14, x+14, y+14);
            for (const [dx, dy] of offsets) {
                if (!selectedIds.length && !avoidName && (dx || dy)) break;
                const cx = x + dx, cy = y + dy;
                if (cx < 13 || cy < 13 || cx > size.x-13 || cy > size.y-30 ||
                    (cx < 52 && cy < 86)) continue;
                if (visit !== focusedVisit && placed.some(r => cx-13 < r.right && cx+13 > r.left &&
                    cy-13 < r.bottom && cy+13 > r.top)) continue;
                if (dx || dy ? coversPlace(cx-14, cy-14, cx+14, cy+14) : avoidName) continue;
                entry.offsetX = dx;
                entry.offsetY = dy;
                pin.hidden = false;
                pin.style.transform = 'translate(' + (cx-12) + 'px,' + (cy-12) + 'px)';
                if (dx || dy) {
                    leader.hidden = false;
                    leader.style.width = Math.hypot(dx, dy) + 'px';
                    leader.style.transform = 'translate(' + x + 'px,' + y + 'px) rotate(' +
                        Math.atan2(dy, dx) + 'rad)';
                }
                placed.push({left: cx-13, right: cx+13, top: cy-13, bottom: cy+13});
                break;
            }
        }
        if (focusedVisit && pins[0]?.visit === focusedVisit && !pins[0].pin.hidden) place(pins[0]);
        entries.forEach(place);
        syncStations?.(map, entries.filter(entry => entry.station &&
            entry.node.style.visibility === 'visible').map(entry => stops[entry.station].name));
        for (const entry of pins) {
            if (!entry.pin.hidden && entry.visit !== focusedVisit &&
                (selectedIds.length || map.getZoom() >= 13)) place(entry);
        }
    }
    map?.on('move', () => drawLabels());
    map?.on('idle', settleLabels);

    // Keep rows mounted so selections preserve scroll, focus and expanded places.
    function renderLeg(parent, i) {
        const leg = legs[i];
        const service = serviceHeading(legs, i);
        if (service) {
            const heading = element(parent, 'div', service.name);
            heading.className = 'trip-service';
            heading.lang = language;
            heading.title = service.en || '';
        }
        const row = element(parent, 'div');
        if (leg.line) {
            const line = lines[leg.line];
            const via = leg.via.map(id => stops[id]);
            const label = element(row, 'strong');
            sign(label, leg.line, false);
            label.append(line.name);
            label.lang = language;
            label.title = line.en || '';
            const endpoints = element(row, 'span');
            endpoints.lang = language;
            const {start, end} = itineraryActions[i];
            if (start !== 'change') pictogram(endpoints, start);
            sign(endpoints, leg.line, true);
            endpoints.append(via[0].name + ' → ' + via.at(-1).name);
            pictogram(endpoints, end);
            row.title = via.map(stop => stop.en || stop.name).join(' → ');
            if (leg.confidence !== 'confirmed') element(row, 'small', ' · ' + leg.confidence);
        } else if (leg.mode === 'walk') {
            walkRow(row, leg, distances[i]);
        } else row.textContent = leg.label || leg.journey.replaceAll('-', ' ');
    }

    const segments = dayGroups.flat();
    const rows = [];
    for (const day of pages) {
        const heading = control(info, day.label, 'Select ' + day.label);
        heading.className = 'trip-date';
        heading.onclick = () => show(day.ids);
        placeList(info, byDate.get(day.label));
        for (const [n, group] of day.groups.entries()) {
            const row = element(info, 'div');
            row.className = 'trip-segment';
            const name = day.label + ' · ' + rideName(group);
            const select = control(row, String(n + 1), name);
            const body = element(row, 'div');
            body.className = 'trip-legs';
            for (const i of group) renderLeg(body, i);
            for (const i of group) placeList(body, byLeg.get(i));
            const check = element(row, 'input');
            check.type = 'checkbox';
            check.setAttribute('aria-label', 'Include ' + name);
            check.onchange = () => show(toggleSegments(selectedIds, group, check.checked), true, false);
            row.onclick = event => {
                if (event.target.closest('input, details.trip-walk-more')) return;
                if (event.ctrlKey || event.metaKey) {
                    show(toggleSegments(selectedIds, group, !check.checked), true, false);
                } else show(group);
            };
            rows.push({row, select, group, check, heading});
        }
    }
    function updateStack(active, reveal) {
        let first;
        let count = 0;
        for (const {row, select, check, group, heading} of rows) {
            const selected = active.has(group[0]);
            row.classList.toggle('trip-dim', active.size > 0 && !selected);
            row.classList.toggle('trip-active', selected);
            select.setAttribute('aria-pressed', String(selected));
            check.checked = selected;
            if (selected) {
                first ??= {row, heading, select};
                count++;
            }
        }
        caption.textContent = !count ? rows.length + ' segments'
            : count === 1 ? 'Segment ' + first.select.textContent
            : count + ' segments selected';
        if (!reveal) return;
        if (!first) {
            info.scrollTop = 0;
            return;
        }
        const {row, heading} = first;
        const top = row.offsetTop - heading.offsetHeight;
        if (count > 1 || top < info.scrollTop || row.offsetTop + row.offsetHeight > info.scrollTop + info.clientHeight) {
            info.scrollTop = Math.max(0, top - (count > 1 ? 0 :
                Math.max(0, (info.clientHeight - heading.offsetHeight - row.offsetHeight) / 2)));
        }
    }

    let selectedIds = [];
    let focusedVisit;
    function step(direction) {
        const target = segmentTarget(segments, currentDay, selectedIds, direction);
        show(target === undefined ? [] : [target]);
    }
    prev.onclick = () => step(-1);
    next.onclick = () => step(1);
    prevDay.onclick = () => show(adjacentDay(dayGroups, selectedIds, -1) ?? []);
    nextDay.onclick = () => show(adjacentDay(dayGroups, selectedIds, 1) ?? []);

    let initial = true;
    const scheduleView = viewScheduler(() => map.stop());
    function show(ids, animate = true, reveal = true, focus = null) {
        focusedVisit = focus;
        placeCard(focus);
        ids = expand(ids);
        selectedIds = ids;
        prev.disabled = !ids.length;
        prevDay.disabled = !ids.length;
        nextDay.disabled = !adjacentDay(dayGroups, ids, 1);
        const active = new Set(ids);
        const selectedDays = pages.filter(day => day.ids.some(i => active.has(i)));
        const day = selectedDays.at(-1) || pages[0];
        updateDays(active, selectedDays);
        currentDay = day;
        next.disabled = segmentTarget(segments, day, ids, 1) === undefined;
        updateStack(active, reveal);
        if (map) scheduleView(animate && !initial,
            burst => renderSelection(ids, active, selectedDays, animate && !burst, focus));
    }

    function renderSelection(ids, active, selectedDays, animate, focus) {
        notice.textContent = '';
        const bounds = new gl.LngLatBounds();
        const events = new Map();
        const stations = new Set();
        let missing = 0;
        legs.forEach((leg, i) => {
            const selected = active.has(i);
            if (!selected || leg.mode === 'gap') return;
            if (paths[i]) {
                bounds.extend(paths[i].bounds);
            } else missing++;
            if (!leg.line) return;
            leg.via.forEach(id => stations.add(id));
            const {start, end} = actions[i];
            for (const [stop, role] of [[leg.via[0], start], [leg.via.at(-1), end]]) {
                if (!role) continue;
                if (!events.has(stop)) events.set(stop, new Set());
                events.get(stop).add(role);
            }
        });
        shown = new Set([...stations].filter(id => markers.has(id)));
        for (const id of shown) bounds.extend(markers.get(id));
        highlight(ids);
        const visible = visibleVisits(visits, active, focus, selectedDays);
        for (const {place} of visible) bounds.extend(place.point);
        if (ids.length && bounds.isEmpty()) {
            notice.textContent = 'No mapped route for this section. Showing the trip overview.';
        } else if (missing) notice.textContent = ids.every(i => !paths[i])
            ? 'Station locations only · track geometry unavailable.'
            : 'Some routes are not mapped yet.';
        prepareLabels(events, visible);
        drawLabels();
        const location = focus?.place.point;
        const target = location ? new gl.LngLatBounds(location, location)
            : ids.length && !bounds.isEmpty() ? bounds : overview;
        const motion = animate && !initial && !matchMedia('(prefers-reduced-motion: reduce)').matches;
        const padding = Math.min(stations.size ? 52 : 28, canvas.clientHeight / 4, canvas.clientWidth / 4);
        if (!target.isEmpty()) map.fitBounds(target, {...fit, padding, duration: motion ? 1200 : 0});
        initial = false;
    }
    // The initial open also queues a toggle. follow() has already fitted it.
    let wasClosed = false;
    details.ontoggle = () => {
        if (!details.open) wasClosed = true;
        else if (wasClosed) {
            wasClosed = false;
            map?.resize();
            show(selectedIds, false, true, focusedVisit);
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
    const canvasSize = () => [canvas.clientWidth, canvas.clientHeight].join('x');
    let lastSize = canvasSize();
    new ResizeObserver(() => {
        if (!map || !details.open || !canvas.clientWidth) return;
        const size = canvasSize();
        if (size === lastSize) return;
        lastSize = size;
        map?.resize();
        show(selectedIds, false, true, focusedVisit);
    }).observe(canvas);
    let current;
    function follow() {
        dock();
        const anchor = anchors.filter(a => a.getBoundingClientRect().top <= innerHeight * 0.55).pop() || null;
        if (current === anchor) return;
        current = anchor;
        const visit = visits.get(anchor?.dataset.tripVisit);
        if (visit) focusPlace(visit);
        else show(anchor ? JSON.parse(anchor.dataset.tripLegs) : []);
    }
    addEventListener('scroll', follow, {passive: true});
    addEventListener('resize', () => { dock(true); follow(); });
    follow();
}
