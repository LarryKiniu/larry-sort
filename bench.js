'use strict';

/**
 * Compares the larry-sort network (with its default recursive block and with
 * a bitonic block) against bitonic sort and Batcher's odd-even merge sort.
 * Run with: npm run bench
 *
 * All three networks get the same treatment for sizes that are not powers of
 * two: missing inputs are +infinity, and comparators whose outcome is fixed by
 * that padding are removed. For bitonic and odd-even this is exact, because
 * every comparator (i, j) has i < j and puts the minimum on i, so padding at
 * indices >= n never moves.
 *
 * Metrics:
 *   depth        layers = pipeline stages / clock cycles when fully parallel
 *   comparators  compare-exchange units when fully unrolled
 *   aligned      share of comparators whose two wires sit in the same row or
 *                the same column when the n wires are laid out row-major on
 *                a 2D grid, with each wire fixed at its grid cell
 *   max wire     longest comparator wire on that grid, in cell pitches
 *                (Manhattan distance)
 *
 * Note on larry sort's layout numbers: logically every comparator is inside a
 * row sort or a column sort, but the flat network relabels wires (a sorted
 * sub-network leaves its outputs on permuted wires), so with wires fixed in
 * place its comparators are not all row/column aligned. Getting full
 * alignment needs explicit routing between rounds, which is the block design
 * reported in the second table.
 */

const { buildNetwork } = require('./network');

const { bitonic: bitonicNet, oddEvenMerge: oddEvenNet } = require('./blocks');

const bitonic = n => bitonicNet(n).layers;
const oddEvenMerge = n => oddEvenNet(n).layers;

// Grid used for the layout metrics. A power-of-two width makes it the most
// favorable layout for bitonic and odd-even (their strides become pure row
// or pure column moves).
function layoutWidth(n) {
    return 2 ** Math.ceil(Math.log2(Math.sqrt(n)));
}

function stats(layers, n) {
    const w = layoutWidth(n);
    let comparators = 0;
    let aligned = 0;
    let maxWire = 0;
    for (const layer of layers) {
        for (const [a, b] of layer) {
            comparators++;
            const dr = Math.abs(Math.floor(a / w) - Math.floor(b / w));
            const dc = Math.abs((a % w) - (b % w));
            if (dr === 0 || dc === 0) aligned++;
            maxWire = Math.max(maxWire, dr + dc);
        }
    }
    return { depth: layers.length, comparators, aligned: aligned / comparators, maxWire };
}

// 0-1 principle check, so the reference networks are known to be correct.
function sortsAllBinaryInputs(layers, n, order) {
    for (let m = 0; m < 1 << n; m++) {
        const v = Array.from({ length: n }, (_, i) => (m >> i) & 1);
        for (const layer of layers) {
            for (const [a, b] of layer) {
                if (v[a] > v[b]) [v[a], v[b]] = [v[b], v[a]];
            }
        }
        for (let k = 1; k < n; k++) if (v[order[k - 1]] > v[order[k]]) return false;
    }
    return true;
}

function verifyReferences() {
    for (let n = 1; n <= 14; n++) {
        const id = [...Array(n).keys()];
        if (!sortsAllBinaryInputs(bitonic(n), n, id)) throw new Error(`bitonic broken at n=${n}`);
        if (!sortsAllBinaryInputs(oddEvenMerge(n), n, id)) throw new Error(`odd-even broken at n=${n}`);
    }
}

// Larry sort as a block design: sort n values using only a k-input sorter
// block, k = sqrt(n). Each round sorts every row (or every column) with one
// block per line, then fixed wiring routes the outputs back to their grid
// cells. Rounds alternate rows and columns, so the routing between rounds is
// a fixed row/column pattern.
//   rounds            row sorts + column sorts
//   blocks (spatial)  blocks needed to do one round in parallel
//   blocks (1 reused) block uses if a single block is time-multiplexed
function blockRounds(n) {
    const cols = Math.ceil(Math.sqrt(n));
    const rows = Math.ceil(n / cols);
    const rowSorts = Math.ceil(Math.log2(rows)) + 1;
    const colSorts = rowSorts - 1;
    return {
        'block size': cols,
        rounds: rowSorts + colSorts,
        'blocks (spatial)': Math.max(rows, cols),
        'blocks (1 reused)': rowSorts * rows + colSorts * cols,
    };
}

function main() {
    verifyReferences();
    const sizes = process.argv.slice(2).map(Number);
    const ns = sizes.length ? sizes : [16, 64, 100, 256, 1000, 1024, 4096, 10000];

    const pct = x => `${Math.round(x * 100)}%`;
    const rows = [];
    for (const n of ns) {
        const larry = buildNetwork(n);
        const l = stats(larry.layers, n);
        const b = stats(bitonic(n), n);
        const o = stats(oddEvenMerge(n), n);
        const lb = buildNetwork(n, { block: 'bitonic' });
        rows.push({
            n,
            'larry depth': l.depth,
            'larry+bitonic depth': lb.depth,
            'bitonic depth': b.depth,
            'odd-even depth': o.depth,
            'larry comps': l.comparators,
            'larry+bitonic comps': lb.comparators,
            'bitonic comps': b.comparators,
            'odd-even comps': o.comparators,
            'larry aligned': pct(l.aligned),
            'bitonic aligned': pct(b.aligned),
            'odd-even aligned': pct(o.aligned),
            'larry max wire': l.maxWire,
            'bitonic max wire': b.maxWire,
            'odd-even max wire': o.maxWire,
        });
    }
    console.log('Fully unrolled networks');
    console.table(rows);

    console.log('Larry sort as a block design (only a sqrt(n)-input sorter block is needed)');
    console.table(ns.map(n => ({ n, ...blockRounds(n) })));
}

if (require.main === module) main();

module.exports = { bitonic, oddEvenMerge, stats, blockRounds };
