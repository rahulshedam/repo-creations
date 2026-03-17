#!/usr/bin/env node

'use strict';

const { Command } = require('commander');
const { loadConfig } = require('../src/config-loader');
const { run } = require('../src/orchestrator');
const reporter = require('../src/reporter');

const program = new Command();

program
  .name('repo-bootstrap')
  .description('Automate GitHub/Bitbucket repo setup from a config file')
  .version('1.0.0')
  .requiredOption('-c, --config <path>', 'path to your YAML config file')
  .option('--dry-run', 'preview all changes without making any API calls')
  .parse(process.argv);

const opts = program.opts();

async function main() {
  try {
    const config = loadConfig(opts.config);
    await run(config, { dryRun: opts.dryRun || false });
  } catch (err) {
    reporter.error(err.message);
    process.exit(1);
  }
}

main();
