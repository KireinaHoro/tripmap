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
