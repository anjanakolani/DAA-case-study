import fs from 'node:fs';
import path from 'node:path';
import { BenchmarkDatasetId, ExhaustiveMode, ScoringConfig } from '../shared/types.ts';
import { benchmarkToCsv, benchmarkToJson, runBenchmark } from './benchmark.ts';

const argDataset = (process.argv[2] as BenchmarkDatasetId | undefined) ?? 'small-exact';
const validDatasets: BenchmarkDatasetId[] = ['small-exact', 'curated-presets', 'scaling-seeded'];
const datasetId: BenchmarkDatasetId = validDatasets.includes(argDataset)
  ? argDataset
  : 'small-exact';
const bonus = Number(process.argv[3] ?? 0);
const scoring: ScoringConfig = {
  groupFormula: 'standard',
  completionBonus: Number.isFinite(bonus) && bonus >= 0 ? Math.floor(bonus) : 0,
};
const argMode = process.argv[4] as ExhaustiveMode | undefined;
const validModes: ExhaustiveMode[] = ['full', 'feasibility', 'full-feasibility'];
const exhaustiveMode: ExhaustiveMode =
  argMode && validModes.includes(argMode) ? argMode : 'full-feasibility';

const report = runBenchmark({
  datasetId,
  runsPerBoard: 5,
  scoring,
  exhaustiveMode,
});

const outDir = path.resolve(process.cwd(), 'benchmark-results');
fs.mkdirSync(outDir, { recursive: true });
const jsonPath = path.join(outDir, `${datasetId}.json`);
const csvPath = path.join(outDir, `${datasetId}.csv`);
fs.writeFileSync(jsonPath, benchmarkToJson(report), 'utf8');
fs.writeFileSync(csvPath, benchmarkToCsv(report), 'utf8');

console.log(
  `Benchmark completed: ${report.datasetName} (${report.runsPerBoard} runs/board, bonus=${scoring.completionBonus}, exhaustiveMode=${report.experimentA.exhaustiveMode})`
);
if (report.environment) {
  console.log(
    `Environment: ${report.environment.platform} (${report.environment.osRelease}) · ${report.environment.arch} · Node ${report.environment.nodeVersion} · CPU: ${report.environment.cpuModel}${report.environment.cpuCores ? ` (${report.environment.cpuCores} cores)` : ''}`
  );
}
console.log(`Saved JSON: ${jsonPath}`);
console.log(`Saved CSV:  ${csvPath}\n`);

console.log(`Experiment A — Feasibility (Ordinary BT vs Exhaustive ${report.experimentA.exhaustiveMode}):`);
for (const r of report.experimentA.rows) {
  console.log(
    `  ${r.boardName.padEnd(20)} ${r.rows}x${r.cols} (${String(r.totalTiles).padStart(2)}t) | ` +
    `BT: ${r.ordinaryBacktracking.avgTimeMs.toFixed(3)}ms, ${r.ordinaryBacktracking.nodesVisited}n, skip=${r.ordinaryBacktracking.duplicateStatesSkipped ?? 0}, status=${r.ordinaryBacktracking.searchStatus}, clr=${r.ordinaryBacktracking.cleared} | ` +
    `EX: ${r.exhaustiveSearch.avgTimeMs.toFixed(3)}ms, ${r.exhaustiveSearch.nodesVisited}n, term=${r.exhaustiveSearch.terminalPathsChecked ?? 0}, status=${r.exhaustiveSearch.searchStatus}, clr=${r.exhaustiveSearch.cleared}`
  );
}

console.log('\nExperiment B — Optimization (Optimization BT vs Branch & Bound):');
for (const r of report.experimentB.rows) {
  console.log(
    `  ${r.boardName.padEnd(20)} ${r.rows}x${r.cols} (${String(r.totalTiles).padStart(2)}t) | ` +
    `BT-Opt: ${r.optimizationBacktracking.avgTimeMs.toFixed(3)}ms, ${r.optimizationBacktracking.nodesVisited}n, score=${r.optimizationBacktracking.finalScore}, ok=${r.optimizationBacktracking.completed} | ` +
    `B&B: ${r.branchAndBound.avgTimeMs.toFixed(3)}ms, ${r.branchAndBound.nodesVisited}n, pruned=${r.branchAndBound.nodesPruned}, score=${r.branchAndBound.finalScore}, opt=${r.branchAndBound.optimalityGuaranteed}`
  );
}
