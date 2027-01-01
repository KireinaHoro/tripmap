const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const browser = {document: {querySelector: () => null}};
vm.runInNewContext(fs.readFileSync('tripmap/static/tripmap.js', 'utf8'), browser);

const walk = name => ({mode: 'walk', journey: 'city-walk-' + name, shape: name});
const gap = {mode: 'gap'};
const source = [
    {legs: [walk('west'), gap, walk('east'), {line: 'train'}, walk('park'), walk('hill')]},
    {legs: [walk('next'), gap, {line: 'bus'}, walk('last')]}
];
const {days, remap} = browser.displayTimeline(source);
assert.equal(days[0].legs.length, 3);
assert.equal(days[0].legs[0].label, 'city walk');
assert.deepEqual([...days[0].legs[0].parts], ['west', 'east']);
assert.deepEqual([...days[0].legs[2].parts], ['park', 'hill']);
assert.equal(days[1].legs.length, 4);
assert.deepEqual([...remap([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])], [0, 1, 2, 3, 4, 5, 6]);
assert.deepEqual([...remap([2])], [0]);
assert.equal(source[0].legs[0].parts, undefined);

const rides = browser.rideGroups([
    {line: 'a', next: 'through'}, {line: 'b', next: 'through'},
    {line: 'c', next: 'transfer'}, {line: 'c', next: 'end'}
]);
assert.deepEqual([...rides[1]], [0, 1, 2]);
assert.deepEqual([...rides[3]], [3]);
assert.equal(browser.lineColor('a', {color: '#127BCD'}), '#127BCD');
assert.equal(browser.lineColor('jr-nara', {}), browser.lineColor('jr-nara', {}));

const service = {name: '快速急行'};
const timeline = [walk('in'),
    {line: 'a', via: ['a','b'], service, next: 'through'},
    {line: 'b', via: ['b','c'], service, next: 'transfer'},
    {line: 'c', via: ['c','d'], service, next: 'end'}, walk('out')];
const actions = browser.stationActions(timeline);
assert.equal(actions[1].start, 'entry');
assert.equal(actions[1].end, null);
assert.equal(actions[2].start, null);
assert.equal(actions[2].end, 'change');
assert.equal(actions[3].start, 'change');
assert.equal(actions[3].end, 'exit');
assert.equal(browser.serviceHeading(timeline, 1), service);
assert.equal(browser.serviceHeading(timeline, 2), undefined);
assert.equal(browser.serviceHeading(timeline, 3), service);
assert.deepEqual([...browser.toggleSegments([3], [1,2,3], true)], [1,2,3]);
assert.deepEqual([...browser.toggleSegments([1,2,3], [1,2], false)], [3]);

const visit = [
    {line: 'portliner', via: ['sannomiya', 'trade-center', 'rccs'], next: 'end'},
    {line: 'portliner', via: ['rccs', 'trade-center'], next: 'end'}
];
assert.equal(browser.stationActions(visit)[0].end, 'exit');
assert.equal(browser.stationActions(visit)[1].start, 'entry');
visit[0].next = 'transfer';
assert.equal(browser.stationActions(visit)[0].end, 'change');

// The KCMI return ends at Trade Center, absent from the outbound anchors.
const kcmi = [
    {journey:'out', line:'portliner', via:['sannomiya','science'], next:'end'},
    {journey:'back', line:'portliner', via:['science','trade-center'], next:'end'}
];
const stopover = [{after:'out', before:'back'}];
const kcmiActions = browser.stationActions(kcmi, stopover);
assert.equal(kcmiActions[0].end, 'exit');
assert.equal(kcmiActions[1].start, 'entry');
assert.equal(browser.stackActions(kcmi, kcmiActions)[0].end, 'reentry');
assert.equal(browser.stationActions(kcmi, [{after:'out', before:'other'}])[0].end, 'change');
kcmi[0].next = 'transfer';
assert.equal(browser.stationActions(kcmi, stopover)[0].end, 'change');

const groups = [[0], [2, 3, 4], [6, 7], [8, 9]];
assert.equal(browser.adjacentDay(groups, [], 1), groups[0]);
assert.equal(browser.adjacentDay(groups, [0], -1), undefined);
assert.equal(browser.adjacentDay(groups, [3], 1), groups[2]);
assert.equal(browser.adjacentDay(groups, [3, 6], -1), groups[0]);
assert.equal(browser.adjacentDay(groups, [3, 6], 1), groups[3]);
assert.equal(browser.adjacentDay(groups, [8], 1), undefined);

const places = {'city-walk-west': {a: {name: 'Park'}},
    'city-walk-east': {a: {name: 'Park'}, b: {name: 'Temple'}}};
const merged = browser.displayTimeline(source, places).days[0].legs[0];
assert.deepEqual([...merged.places].map(p => p.name), ['Park', 'Temple']);
assert.equal(browser.walkTitle(merged), 'City Walk');
assert.equal(browser.walkTitle({journey: 'kobe-evening'}), 'Kobe Evening Walk');
const pt = x => ({x, distanceTo: b => Math.abs(x-b.x)});
assert.equal(browser.walkDistance([[pt(0), pt(700)], [pt(9000), pt(9400)]]), '1.1 km');
assert.equal(browser.walkDistance([]), '');

const segments = groups.flat();
const day = {ids: [2,3,4], groups: [[2,3], [4]]};
assert.equal(browser.segmentTarget(segments, day, day.ids, 1), 2);
assert.equal(browser.segmentTarget(segments, day, day.ids, -1), 4);
assert.equal(browser.segmentTarget(segments, day, [2,3], 1), 4);
assert.equal(browser.segmentTarget(segments, day, [4], 1), 6);
assert.equal(browser.segmentTarget(segments, day, [2,3], -1), 0);
assert.equal(browser.segmentTarget(segments, {ids:[0], groups:[[0]]}, [0], 1), 2);

const roundTrip = [
    {line: 'a', via: ['a','b'], next: 'end'}, walk('park'),
    {line: 'a', via: ['b','a'], next: 'end'}
];
const directional = browser.stationActions(roundTrip);
const paired = browser.stackActions(roundTrip, directional);
assert.equal(paired[0].end, 'reentry');
assert.equal(paired[2].start, null);
assert.equal(directional[0].end, 'exit');
assert.equal(directional[2].start, 'entry');
roundTrip[2].via[0] = 'c';
assert.equal(browser.stackActions(roundTrip, directional)[0].end, 'exit');
assert.deepEqual([...browser.markerActions(new Set(['exit', 'entry']))], ['reentry']);
assert.deepEqual([...browser.markerActions(new Set(['entry', 'exit', 'change']))], ['reentry', 'change']);
assert.deepEqual([...browser.markerActions(new Set(['exit']))], ['exit']);

const hotel = {point: [135,35], visits: [{id:'first'}, {id:'second'}]};
const poi = browser.placeVisits({hotel, garden: {point: null, visits: [{id:'garden', during:'walk'}]}});
const [stay1, stay2, garden] = poi.visits.values();
stay1.related = [0,1];
stay2.related = [5];
garden.related = [2];
assert.equal(poi.walkPlaces.walk.garden, garden);
assert.equal(browser.visibleVisits(poi.visits, new Set()).length, 1);
assert.equal(browser.visibleVisits(poi.visits, new Set([1]))[0], stay1);
assert.equal(browser.visibleVisits(poi.visits, new Set([5]))[0], stay2);
assert.equal(browser.visibleVisits(poi.visits, new Set([2])).length, 0);
assert.equal(browser.visibleVisits(poi.visits, new Set([0,5]), stay2)[0], stay2);


const stay = {date:'2026-12-10', after:'arrival', before:'departure', legs:[1], departure:5};
const scoped = browser.placeVisits({
    lodging: {kind:'lodging', point:[135,35], visits:[{...stay, id:'hotel'}]},
    soba: {kind:'restaurant', point:[135,35], visits:[{...stay, id:'soba'}]},
    lunch: {kind:'restaurant', point:[135,35], visits:[
        {id:'lunch', date:'2026-12-11', after:'train', before:'liner', legs:[2], departure:3}]},
    cafe: {kind:'cafe', point:[135,35], visits:[{id:'coffee',date:'2026-12-11',legs:[2,3,4]}]},
    next: {kind:'lodging', point:[135,35], visits:[
        {id:'next',date:'2026-12-12',after:'walk',before:'bus',legs:[6],departure:7}]}
});
const pages = [
    {label:'2026-12-10', ids:[0,1]}, {label:'2026-12-11', ids:[2,3,4]},
    {label:'2026-12-12', ids:[5,6]}, {label:'2026-12-13', ids:[7,8]}
];
browser.indexVisits(scoped.visits, pages, ids => ids, ids => ids);
const pinsFor = (...ids) => Array.from(browser.visibleVisits(scoped.visits, new Set(ids), null, pages), v => v.id);
assert.deepEqual(pinsFor(0), []);
assert.deepEqual(pinsFor(1), ['hotel','soba']);
assert.deepEqual(pinsFor(2,3,4), ['hotel','lunch','coffee']);
assert.deepEqual(pinsFor(2), ['hotel','lunch']);
assert.deepEqual(pinsFor(3), ['lunch']);
assert.deepEqual(pinsFor(4), ['hotel']);
assert.deepEqual(pinsFor(5), ['hotel']);
assert.deepEqual(pinsFor(6), ['next']);
assert.deepEqual(pinsFor(5,6), ['hotel','next']);
assert.deepEqual(pinsFor(7), ['next']);
assert.deepEqual(pinsFor(8), []);

const covered = browser.coveredCredits({
    textContent: 'Graph | Router',
    querySelectorAll: () => [{dataset:{attribution:'Graph data © Example'}}]
});
assert(covered.has('© OpenStreetMap contributors (ODbL)'));
assert(covered.has('Graph data © Example'));
assert(covered.has('Graph | Router'));
assert(!covered.has('Additional survey · © OpenStreetMap contributors (ODbL)'));

let now = 0, timer, stops = 0;
const clock = {
    performance: {now: () => now},
    clearTimeout: id => { if (id === timer) timer = undefined; },
    setTimeout: fn => timer = fn
};
const views = [];
const schedule = browser.viewScheduler(() => stops++, clock);
schedule(true, burst => { assert.equal(burst, false); views.push(1); });
now += 100;
schedule(true, () => views.push(2));
now += 100;
schedule(true, burst => { assert.equal(burst, true); views.push(3); });
assert.deepEqual(views,[1]);
assert.equal(stops,2);
timer();
assert.deepEqual(views,[1,3]);
now += 500;
schedule(true, () => views.push(4));
schedule(true, () => views.push(5));
schedule(false, () => views.push(6));
assert.deepEqual(views,[1,3,4,6]);
assert.equal(timer,undefined);

// Interrupt the Inari ride with a walk and return before the camera settles.
// Neither direction should need an idle event or another tile layout.
const base = {
    sources: {shortbread: {type: 'vector'}},
    layers: [{id: 'station-names', source: 'shortbread', 'source-layer': 'public_transport',
              filter: ['has', 'name']}]
};
const inari = {name: '稲荷', point: [135.77, 34.97]};
const sync = browser.stationLabels(base, [inari]);
const changes = [];
const map = {
    getLayer: id => base.layers.find(layer => layer.id === id),
    setFeatureState({source, sourceLayer, id}, {replaced}) {
        assert.equal(source, 'shortbread');
        assert.equal(sourceLayer, 'public_transport');
        changes.push([id, replaced]);
    }
};
assert.deepEqual(JSON.parse(JSON.stringify(base.layers[1].filter)), ['all', ['has', 'name'],
    ['any', ['all', ['in', ['get', 'name'], ['literal', ['稲荷', '稲荷駅']]],
        ['<', ['distance', {type: 'Point', coordinates: inari.point}], 300]]]]);
sync(map, ['稲荷']);
sync(map, ['稲荷']); // another movement frame
sync(map, []);
sync(map, ['稲荷駅']);
assert.deepEqual(changes, [
    ['稲荷', true], ['稲荷駅', true], ['稲荷', false], ['稲荷駅', false],
    ['稲荷', true], ['稲荷駅', true]
]);
assert.equal(browser.stationLabels({layers: []}, [inari]), null);
