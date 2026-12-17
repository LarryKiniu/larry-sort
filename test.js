'use strict';

const test = require('node:test');
const assert = require('node:assert');
const sort = require('./index');
const { buildNetwork, gridShape } = require('./network');

const numeric = (a, b) => a - b;

/**
 * 0-1 principle: a comparator network sorts every input if and only if it
 * sorts every 0/1 input. This runs all 2^n binary inputs at once, one bit per
 * input. A comparator on bitsets is lo = a AND b, hi = a OR b.
 */
function sortsAllBinaryInputs(net) {
    const n = net.n;
    const inputs = 2 ** n;
    const words = Math.max(1, inputs >>> 5);
    const wires = [];
    for (let i = 0; i < n; i++) {
        const w = new Uint32Array(words);
        for (let m = 0; m < inputs; m++) {
            if ((m >> i) & 1) w[m >>> 5] |= 1 << (m & 31);
        }
        wires.push(w);
    }
    for (const layer of net.layers) {
        for (const [lo, hi] of layer) {
            const a = wires[lo];
            const b = wires[hi];
            for (let k = 0; k < words; k++) {
                const x = a[k];
                const y = b[k];
                a[k] = x & y;
                b[k] = x | y;
            }
        }
    }
    // sorted means no input has a 1 directly before a 0 in output order
    for (let k = 0; k + 1 < n; k++) {
        const a = wires[net.order[k]];
        const b = wires[net.order[k + 1]];
        for (let t = 0; t < words; t++) {
            if (a[t] & ~b[t]) return false;
        }
    }
    return true;
}

test('edge cases', () => {
    assert.deepStrictEqual(sort([]), []);
    assert.deepStrictEqual(sort([3]), [3]);
    assert.deepStrictEqual(sort([2, 1]), [1, 2]);
    assert.deepStrictEqual(sort([3, 1, 2]), [1, 2, 3]);
});

test('README example', () => {
    assert.deepStrictEqual(
        sort([13, 1, 90, 102, 4, 7, 4, 59, 100, 201, 3, 77, 20, 62]),
        [1, 3, 4, 4, 7, 13, 20, 59, 62, 77, 90, 100, 102, 201]
    );
});

test('does not mutate the input', () => {
    const input = [5, 3, 9, 1, 7];
    sort(input);
    assert.deepStrictEqual(input, [5, 3, 9, 1, 7]);
});

test('random arrays match the reference sort (duplicates, negatives)', () => {
    for (let n = 0; n <= 150; n++) {
        for (let t = 0; t < 20; t++) {
            const a = Array.from({ length: n }, () => Math.floor(Math.random() * 60) - 20);
            assert.deepStrictEqual(sort(a), [...a].sort(numeric), `n=${n} input=${a}`);
        }
    }
});

test('large random arrays', () => {
    for (const n of [500, 1000, 2025]) {
        const a = Array.from({ length: n }, () => Math.random());
        assert.deepStrictEqual(sort(a), [...a].sort(numeric));
    }
});

test('already sorted and reversed input', () => {
    for (const n of [10, 17, 64, 99, 200]) {
        const asc = Array.from({ length: n }, (_, i) => i);
        assert.deepStrictEqual(sort(asc), asc);
        assert.deepStrictEqual(sort([...asc].reverse()), asc);
    }
});

test('strings and custom comparator', () => {
    assert.deepStrictEqual(sort(['pear', 'apple', 'fig']), ['apple', 'fig', 'pear']);
    assert.deepStrictEqual(sort([1, 2, 3, 4, 5], (a, b) => b - a), [5, 4, 3, 2, 1]);
});

test('0-1 principle: network sorts every binary input for n <= 20', () => {
    for (let n = 0; n <= 20; n++) {
        assert.ok(sortsAllBinaryInputs(buildNetwork(n)), `n=${n}`);
    }
});

test('pass count is the minimum that sorts (n <= 16)', () => {
    for (let n = 3; n <= 16; n++) {
        const { rows, cols } = gridShape(n);
        const fewer = buildNetwork(n, {
            passes: (r, c) =>
                r === rows && c === cols ? Math.ceil(Math.log2(rows)) : Math.ceil(Math.log2(r)) + 1,
        });
        assert.ok(!sortsAllBinaryInputs(fewer), `n=${n} sorts with one pass fewer`);
    }
});

test('network uses n wires and parallel layers on disjoint wires', () => {
    for (const n of [2, 5, 16, 50, 100, 1000]) {
        const net = buildNetwork(n);
        assert.strictEqual(buildNetwork(n), net); // depends on n only (cached)
        assert.deepStrictEqual([...net.order].sort(numeric), [...Array(n).keys()]);
        for (const layer of net.layers) {
            const used = new Set();
            for (const [lo, hi] of layer) {
                assert.ok(lo >= 0 && hi < n && lo !== hi, 'wire out of range');
                assert.ok(!used.has(lo) && !used.has(hi), 'wire reused within a layer');
                used.add(lo);
                used.add(hi);
            }
        }
    }
});

test('pluggable blocks: bitonic and odd-even blocks sort every binary input for n <= 20', () => {
    for (const block of ['bitonic', 'odd-even']) {
        for (let n = 0; n <= 20; n++) {
            assert.ok(sortsAllBinaryInputs(buildNetwork(n, { block })), `block=${block} n=${n}`);
        }
    }
});

test('pluggable blocks: random arrays and custom block function', () => {
    const { bitonic } = require('./blocks');
    const custom = k => bitonic(k);
    for (const block of ['bitonic', 'odd-even', custom]) {
        for (const n of [3, 10, 37, 100, 500]) {
            const net = buildNetwork(n, { block });
            const a = Array.from({ length: n }, () => Math.floor(Math.random() * 40));
            const wires = a.slice();
            for (const layer of net.layers) {
                for (const [lo, hi] of layer) {
                    if (wires[lo] > wires[hi]) [wires[lo], wires[hi]] = [wires[hi], wires[lo]];
                }
            }
            assert.deepStrictEqual(net.order.map(i => wires[i]), [...a].sort(numeric));
        }
    }
});

test('pluggable blocks: invalid blocks are rejected', () => {
    assert.throws(() => buildNetwork(9, { block: 'quick' }), TypeError);
    assert.throws(() => buildNetwork(9, { block: () => ({ layers: [], order: [] }) }), TypeError);
});
