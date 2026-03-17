'use strict';

const chalk = require('chalk');

const reporter = {
  header(msg) {
    console.log('\n' + chalk.bold.white('━━ ' + msg));
  },

  repoHeader(org, name) {
    console.log('\n' + chalk.bold.cyan('═══ ' + org + '/' + name + ' ═══'));
  },

  step(msg) {
    console.log(chalk.gray('   → ') + msg);
  },

  success(msg) {
    console.log(chalk.green('   ✓ ') + msg);
  },

  warn(msg) {
    console.log(chalk.yellow('   ⚠ ') + msg);
  },

  info(msg) {
    console.log(chalk.blue('   ℹ ') + msg);
  },

  error(msg) {
    console.error(chalk.red('\n   ✗ Error: ') + msg);
  },

  dryRun(msg) {
    console.log(chalk.cyan('   ◆ [dry-run] ') + msg);
  },

  summary(created, updated, skipped) {
    console.log('\n' + chalk.bold.white('━━ Summary'));
    if (created > 0) console.log(chalk.green(`   ✓ ${created} created`));
    if (updated > 0) console.log(chalk.yellow(`   ↑ ${updated} updated`));
    if (skipped > 0) console.log(chalk.gray(`   – ${skipped} skipped`));
  },
};

module.exports = reporter;
