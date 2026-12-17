# Changelog

## 2.0.0

Larry sort is rebuilt as a sorting network: a recursive shearsort with a pluggable block.

### Fixed
- Arrays of length 0 and 1 no longer crash with `Maximum call stack size exceeded`.
- Results are now always sorted. In 1.0.6, about 40% of random arrays of up to 60 elements came back in the wrong order, especially with duplicates or negative numbers.

### Changed
- `sort(array)` is now a fixed, data-oblivious sorting network. Every row and column is sorted with larry sort itself, recursively, down to a single comparator.
- The number of rounds is now `ceil(log2(rows)) + 1` row sorts, with a column sort between each pair. This is proven correct and, for small sizes, checked to be minimal. It replaces the √m + 1 rule.
- `sort` returns a new array and never modifies its input.
- Memoization is removed. Network layouts are cached per input size instead.
- Requires Node.js 18 or later.

### Added
- `sort(array, compare)` accepts a standard comparator.
- `buildNetwork(n, { block })` returns the network as layers of compare-exchange pairs, for use in hardware. The block can be `'larry'` (default), `'bitonic'`, `'odd-even'` or your own function.
- `blocks`: bitonic and odd-even merge sorter networks for any size.
- Tests with `npm test`, including exhaustive 0-1 checks for every n up to 20.
- `npm run bench` compares larry sort with bitonic and odd-even merge sort.
- A write-up in `docs/recursive-shearsort.md`, and a LICENSE file.

### Removed
- Internal files `grid.js`, `sort-grid.js` and `walk-grid.js`.
