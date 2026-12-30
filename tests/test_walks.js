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

const line = {name: '南海本線', en: 'Nankai Main Line'};
const southern = {service: {name: '特急サザン', en: 'Limited Express Southern'}};
assert.equal(browser.rideLabel(line, southern), '南海本線 · 特急サザン');
assert.equal(browser.rideLabel(line, southern, 'en'), 'Nankai Main Line · Limited Express Southern');
assert.equal(browser.rideLabel(line, {}), '南海本線');
