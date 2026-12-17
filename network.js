'use strict';

const blocks = require('./blocks');

/**
 * Builds the larry-sort sorting network for `n` inputs.
 *
 * Larry sort on n elements:
 *   1. lay the elements on a rows x cols grid (cols = ceil(sqrt(n))),
 *      padding the empty cells with +infinity
 *   2. sort even rows ascending and odd rows descending
 *   3. sort every column ascending
 *   4. repeat steps 2-3 (see defaultPasses), ending with a row sort
 *   5. walk the grid in snake order
 *
 * In other words: recursive shearsort with a pluggable block. The row and
 * column sorts in steps 2 and 3 are done by a "block", a sorter for about
 * sqrt(n) values. By default the block is larry sort itself, built by calling
 * buildNetwork recursively, so the only primitive is the base case: a single
 * 2-wire compare-exchange. Any other sorting network can be plugged in
 * instead (see blocks.js and the `block` option).
 *
 * The recursion happens once, when the network is built. The result is a flat,
 * data-oblivious network: a list of layers, each a list of [lo, hi]
 * compare-exchange pairs on disjoint wires. After a pair runs, wire `lo` holds
 * the smaller value. A whole layer can run in parallel, as one hardware stage.
 *
 * Padding is resolved at build time. A padding cell always holds +infinity,
 * so any comparator that touches one has a known outcome. It is either a
 * no-op or a fixed swap, and a fixed swap is just a relabeling of wires. Such
 * comparators are never emitted. As a result, the network for n uses exactly
 * n physical wires, numbered 0..n-1, which is what lets it be embedded inside
 * a larger network.
 *
 * Returned network:
 *   layers       array of layers of [lo, hi] pairs
 *   order        order[k] is the wire holding the k-th smallest value
 *   depth        number of layers
 *   comparators  total number of compare-exchange pairs
 */

// Number of row sorts for a rows x cols grid, with a column sort between each
// pair: ceil(log2(rows)) + 1. This is the shearsort bound, and it makes larry
// sort provably correct by induction on n:
//   - shearsort proves that ceil(log2(rows)) passes of (snake row sort,
//     column sort) followed by one more snake row sort leave the grid sorted
//     in snake order, given that each row and column sort is correct
//   - every row and column sort here is larry sort on fewer elements, which
//     is correct by the induction hypothesis (the base case is a comparator)
// The exhaustive 0-1 tests show this count is also the minimum for n <= 22.
// It can be overridden for experiments.
function defaultPasses(rows) {
    return Math.ceil(Math.log2(rows)) + 1;
}

const cache = new Map();

function gridShape(n) {
    const cols = Math.ceil(Math.sqrt(n));
    const rows = Math.ceil(n / cols);
    return { rows, cols };
}

/**
 * Applies `sub` (a network for line.length wires) to grid positions `line`.
 * `phys` maps a grid position to its physical wire; null means padding.
 * Comparators are written into `out`, indexed by the sub-network's layer, so
 * that sub-networks applied to disjoint lines run in the same layers.
 * When `descending` is true, the line ends up sorted largest-first.
 */
function applyLine(sub, line, phys, out, layerOffset, descending) {
    // local[i] is the physical wire currently holding sub-network wire i
    const local = line.map(p => phys[p]);
    sub.layers.forEach((layer, j) => {
        for (const [lo, hi] of layer) {
            const a = local[lo];
            const b = local[hi];
            if (b === null) continue; // hi already holds the max: no-op
            if (a === null) {
                // lo holds +infinity, so the swap always happens: relabel
                local[lo] = b;
                local[hi] = null;
                continue;
            }
            out[layerOffset + j].push([a, b]);
        }
    });
    const len = line.length;
    for (let k = 0; k < len; k++) {
        const target = descending ? line[len - 1 - k] : line[k];
        phys[target] = local[sub.order[k]];
    }
}

// Resolves the block for a line of k wires and checks its shape.
function blockNetwork(block, k, passes) {
    const net = block === 'larry'
        ? buildNetwork(k, { passes })
        : (typeof block === 'function' ? block : BLOCKS[block])(k);
    if (!net || !Array.isArray(net.layers) || !Array.isArray(net.order) || net.order.length !== k) {
        throw new TypeError(`block must return { layers, order } for ${k} wires`);
    }
    return net;
}

const BLOCKS = {
    bitonic: blocks.bitonic,
    'odd-even': blocks.oddEvenMerge,
};

function build(n, passes, block) {
    if (n <= 1) return { layers: [], order: n === 1 ? [0] : [] };
    if (n === 2) return { layers: [[[0, 1]]], order: [0, 1] }; // base case

    const { rows, cols } = gridShape(n);
    const rowNet = blockNetwork(block, cols, passes);
    const colNet = blockNetwork(block, rows, passes);

    // phys[position] = physical wire at that grid position, null = padding
    const phys = Array.from({ length: rows * cols }, (_, p) => (p < n ? p : null));
    const steps = []; // raw layers in program order
    const count = passes(rows, cols);

    for (let pass = 0; pass < count; pass++) {
        // rows: even ascending, odd descending, all rows in parallel
        let base = steps.length;
        for (let j = 0; j < rowNet.layers.length; j++) steps.push([]);
        for (let r = 0; r < rows; r++) {
            const line = Array.from({ length: cols }, (_, c) => r * cols + c);
            applyLine(rowNet, line, phys, steps, base, r % 2 === 1);
        }
        // The last column sort would run on an already snake-sorted grid,
        // where it is a no-op, so it is skipped.
        if (pass === count - 1) break;
        // columns: ascending, all columns in parallel
        base = steps.length;
        for (let j = 0; j < colNet.layers.length; j++) steps.push([]);
        for (let c = 0; c < cols; c++) {
            const line = Array.from({ length: rows }, (_, r) => r * cols + c);
            applyLine(colNet, line, phys, steps, base, false);
        }
    }

    // snake walk: left to right on even rows, right to left on odd rows
    const order = [];
    for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
            const p = r % 2 === 0 ? r * cols + c : r * cols + (cols - 1 - c);
            if (phys[p] !== null) order.push(phys[p]);
        }
    }

    return { layers: schedule(steps.flat(), n), order };
}

/**
 * Packs comparators into as few layers as possible (as-soon-as-possible
 * scheduling). Each comparator goes one layer after the latest layer that
 * already uses either of its wires. Per-wire order is preserved, so the
 * network computes exactly the same function.
 */
function schedule(comparators, n) {
    const ready = new Array(n).fill(0);
    const layers = [];
    for (const [a, b] of comparators) {
        const at = Math.max(ready[a], ready[b]);
        if (!layers[at]) layers[at] = [];
        layers[at].push([a, b]);
        ready[a] = ready[b] = at + 1;
    }
    return layers;
}

/**
 * @param {number} n number of inputs
 * @param {object} [options]
 * @param {'larry'|'bitonic'|'odd-even'|Function} [options.block='larry']
 *        sorter used for the rows and columns. 'larry' recurses; any other
 *        block is used directly. A function receives k and must return
 *        { layers, order } for exactly k wires.
 * @param {Function} [options.passes] (rows, cols) => number of row sorts,
 *        for experiments. Defaults to ceil(log2(rows)) + 1.
 */
function buildNetwork(n, options = {}) {
    if (!Number.isInteger(n) || n < 0) {
        throw new RangeError('n must be a non-negative integer');
    }
    const passes = options.passes || defaultPasses;
    const block = options.block || 'larry';
    if (typeof block !== 'function' && block !== 'larry' && !BLOCKS[block]) {
        throw new TypeError(`unknown block "${block}"`);
    }
    const key = `${block}:${n}`;
    const useCache = passes === defaultPasses && typeof block === 'string';
    if (useCache && cache.has(key)) return cache.get(key);
    const { layers, order } = build(n, passes, block);
    const network = Object.freeze({
        n,
        block: typeof block === 'string' ? block : 'custom',
        layers,
        order,
        depth: layers.length,
        comparators: layers.reduce((sum, layer) => sum + layer.length, 0),
    });
    if (useCache) cache.set(key, network);
    return network;
}

module.exports = { buildNetwork, gridShape, defaultPasses };
