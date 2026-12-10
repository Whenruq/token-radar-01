// Token Launch Radar — entrypoint.
//
// Reads the sealed snapshot, ranks the pre-token protocols with the model
// in lib/model.ts, and writes:
//   /output/board.json          the ranked board
//   /output/dashboard/data.js   the dashboard's data, beside the page
//   /output/dashboard/          copied from this repository's dashboard/
//   /output/screenshots/        copied from this repository's screenshots/
//   /output/dossier.json        buildDossier over the output above
//
// Run locally with:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
//
// The program is deterministic: two runs write the same bytes. It uses only
// the Node standard library and never touches the network.

import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildBoard, type Board, type Snapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const repoDir = dirname(fileURLToPath(import.meta.url));

function parseArgs(argv: string[]): { input: string; output: string } {
  let input = '/input/snapshot.json';
  let output = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--input' && argv[i + 1]) input = argv[++i];
    else if (argv[i] === '--output' && argv[i + 1]) output = argv[++i];
  }
  return { input: resolve(input), output: resolve(output) };
}

function round(x: number, digits: number): number {
  const f = 10 ** digits;
  return Math.round(x * f) / f;
}

/** The board as written to board.json: full rows, farm steps included. */
function boardJson(board: Board): string {
  const payload = {
    as_of: board.as_of,
    source: board.source,
    floor_usd: board.floor_usd,
    counts: board.counts,
    total_implied_usd: board.totalImpliedUsd,
    global_geo_mean_multiple: round(board.globalGeoMeanMultiple, 4),
    verdict_counts: board.verdictCounts,
    held_out: {
      live_protocols: board.heldOut.liveCount,
      shrunk: {
        median_abs_log_error: round(board.heldOut.shrunk.medianAbsLogError, 3),
        median_ratio: round(board.heldOut.shrunk.medianRatio, 2),
        within_2x_share: round(board.heldOut.shrunk.within2xShare, 3),
      },
      previous: {
        median_abs_log_error: round(board.heldOut.previous.medianAbsLogError, 3),
        median_ratio: round(board.heldOut.previous.medianRatio, 2),
        within_2x_share: round(board.heldOut.previous.within2xShare, 3),
      },
    },
    rows: board.rows.map((r) => ({
      slug: r.slug,
      name: r.name,
      category: r.category,
      chains: r.chains,
      rank: r.rank,
      tvl_usd: r.tvl_usd,
      change_7d: r.change_7d,
      age_days: r.age_days,
      multiple: round(r.multiple, 4),
      multiple_source: r.multiple_source,
      multiple_samples: r.multiple_samples,
      growth: round(r.growth, 4),
      maturity: round(r.maturity, 4),
      odds: round(r.odds, 4),
      implied_value_usd: r.implied_value_usd,
      implied_low_usd: r.implied_low_usd,
      implied_high_usd: r.implied_high_usd,
      band: round(r.band, 3),
      confidence: r.confidence,
      watchlist: r.watchlist,
      signal: r.signal,
      break_even_implied_usd: r.break_even_implied_usd,
      farm_implied_usd: r.farm_implied_usd,
      max_gas_usd: r.max_gas_usd,
      wallets: Math.round(r.wallets),
      ev_usd: round(r.ev_usd, 2),
      capital_usd: round(r.capital_usd, 2),
      net_per_hour: round(r.net_per_hour, 2),
      verdict: r.verdict,
      farm_steps: r.farm_steps,
    })),
  };
  return JSON.stringify(payload, null, 2) + '\n';
}

/**
 * The dashboard's data, written beside the page as data.js. Compact on
 * purpose: the dossier shows the dashboard's source whole only while it
 * fits in 65,536 bytes, so the rows travel without their farm steps (the
 * page rebuilds the same plan text from the row's own numbers).
 */
function dataJs(board: Board): string {
  const payload = {
    asOf: board.as_of,
    floorUsd: board.floor_usd,
    counts: board.counts,
    totalImpliedUsd: board.totalImpliedUsd,
    globalGeoMeanMultiple: round(board.globalGeoMeanMultiple, 4),
    verdictCounts: board.verdictCounts,
    oddsBuckets: board.oddsBuckets.map((b) => ({
      bucket: b.bucket,
      total: b.total,
      issued: b.issued,
      odds: round(b.odds, 3),
    })),
    heldOut: {
      live: board.heldOut.liveCount,
      shrunk: {
        logErr: round(board.heldOut.shrunk.medianAbsLogError, 2),
        ratio: round(board.heldOut.shrunk.medianRatio, 2),
        within2x: round(board.heldOut.shrunk.within2xShare, 3),
      },
      previous: {
        logErr: round(board.heldOut.previous.medianAbsLogError, 2),
        ratio: round(board.heldOut.previous.medianRatio, 2),
        within2x: round(board.heldOut.previous.within2xShare, 3),
      },
    },
    categoryTable: board.categoryTable.map((c) => [
      c.category,
      c.peers,
      round(c.multiple, 3),
      c.ranked,
    ]),
    // Rows travel as arrays in rank order (rank = index + 1) to keep the
    // dashboard's source inside the dossier's 65,536-byte text cap:
    // [slug, name, category, firstFourChainsCsv, chainCount, tvl, change7d,
    //  ageDays, multiple, multipleSource, multipleSamples, growth, maturity,
    //  odds, implied, wallets, ev, capital, netPerHour, verdict, band,
    //  confidence, watchlist, signal, breakEvenImplied, farmImplied, maxGas]
    rows: board.rows.map((r) => [
      r.slug,
      r.name,
      r.category,
      r.chains.slice(0, 4).join(', '),
      r.chains.length,
      r.tvl_usd,
      r.change_7d,
      r.age_days,
      round(r.multiple, 3),
      r.multiple_source,
      r.multiple_samples,
      round(r.growth, 3),
      round(r.maturity, 3),
      round(r.odds, 3),
      r.implied_value_usd,
      Math.round(r.wallets),
      round(r.ev_usd, 1),
      round(r.capital_usd, 0),
      round(r.net_per_hour, 1),
      r.verdict,
      round(r.band, 2),
      r.confidence,
      r.watchlist ? 1 : 0,
      r.signal,
      r.break_even_implied_usd,
      r.farm_implied_usd,
      round(r.max_gas_usd, 0),
    ]),
  };
  return 'window.RADAR = ' + JSON.stringify(payload) + ';\n';
}

function main(): void {
  const { input, output } = parseArgs(process.argv.slice(2));
  const snapshot = JSON.parse(readFileSync(input, 'utf8')) as Snapshot;
  const board = buildBoard(snapshot);

  mkdirSync(output, { recursive: true });
  writeFileSync(join(output, 'board.json'), boardJson(board));

  cpSync(join(repoDir, 'dashboard'), join(output, 'dashboard'), { recursive: true });
  cpSync(join(repoDir, 'screenshots'), join(output, 'screenshots'), { recursive: true });
  writeFileSync(join(output, 'dashboard', 'data.js'), dataJs(board));

  const dossier = buildDossier(output, { text_max_bytes: 65_536 });
  writeFileSync(join(output, 'dossier.json'), dossier);
}

main();
