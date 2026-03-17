'use strict';

const prompts = require('prompts');
const reporter = require('./reporter');

// Counts for summary
const counts = { created: 0, updated: 0, skipped: 0 };

async function run(config, { dryRun }) {
  // Reset counts
  counts.created = 0;
  counts.updated = 0;
  counts.skipped = 0;

  const adapter = createAdapter(config);

  console.log('');
  console.log(
    require('chalk').bold.white('  repo-bootstrap') +
    require('chalk').gray(` v1.0.0  ·  provider: ${config.provider}`)
  );

  if (dryRun) {
    reporter.warn('DRY RUN mode — no changes will be made to any API\n');
  }

  for (const repo of config.repos) {
    reporter.repoHeader(repo.org, repo.name);
    await handleRepo(adapter, config, repo, dryRun);

    // Global members (all repos) + per-repo members; per-repo overrides role for same user
    const members = mergeMembers(config.members || [], repo.members || []);
    if (members.length > 0) {
      await handleMembers(adapter, config, repo, members, dryRun);
    }

    // Global branches (all repos) + per-repo branches; per-repo overrides by branch name
    const branches = mergeBranches(config.branches || [], repo.branches || []);
    if (branches.length > 0) {
      await handleBranches(adapter, config, repo, branches, dryRun);
    }
  }

  reporter.summary(counts.created, counts.updated, counts.skipped);
  console.log('');
}

function createAdapter(config) {
  if (config.provider === 'github') {
    const { GitHubAdapter } = require('./adapters/github-adapter');
    return new GitHubAdapter(config.auth.token);
  } else {
    const { BitbucketAdapter } = require('./adapters/bitbucket-adapter');
    return new BitbucketAdapter(config.auth.token, config.auth.username);
  }
}

// Merge global + per-repo members; same username in repo.members overrides role
function mergeMembers(globalMembers, repoMembers) {
  const byUsername = new Map();
  for (const m of globalMembers) {
    if (m.username) byUsername.set(m.username, { ...m });
  }
  for (const m of repoMembers) {
    if (m.username) byUsername.set(m.username, { ...m });
  }
  return Array.from(byUsername.values());
}

// Merge global + per-repo branches; same branch name in repo.branches overrides
function mergeBranches(globalBranches, repoBranches) {
  const byName = new Map();
  for (const b of globalBranches) {
    if (b.name) byName.set(b.name, { ...b });
  }
  for (const b of repoBranches) {
    if (b.name) byName.set(b.name, { ...b });
  }
  return Array.from(byName.values());
}

// ─── Ask user helper ─────────────────────────────────────────────────────────

async function askUpdate(message) {
  const response = await prompts({
    type: 'confirm',
    name: 'update',
    message,
    initial: true,
  });
  // prompts returns undefined if user force-quits (Ctrl+C)
  if (response.update === undefined) {
    reporter.info('Cancelled by user');
    process.exit(0);
  }
  return response.update;
}

// ─── Repo ────────────────────────────────────────────────────────────────────

async function handleRepo(adapter, config, repo, dryRun) {
  reporter.header('Repository');

  const { org, name, visibility = 'private', description = '' } = repo;

  reporter.step(`Checking if ${org}/${name} exists...`);
  const exists = await adapter.repoExists(org, name);

  if (exists) {
    reporter.warn(`${org}/${name} already exists`);

    if (dryRun) {
      reporter.dryRun(`Would ask: update repo settings (visibility, description)?`);
    } else {
      const update = await askUpdate(`Update repo settings (visibility="${visibility}", description) to match config?`);
      if (update) {
        await adapter.updateRepo(org, name, { visibility, description });
        reporter.success('Repo settings updated');
        counts.updated++;
      } else {
        reporter.info('Skipped repo settings');
        counts.skipped++;
      }
    }
  } else {
    if (dryRun) {
      reporter.dryRun(`Would create repo: ${org}/${name} (${visibility})`);
    } else {
      await adapter.createRepo(org, name, { visibility, description });
      reporter.success(`Created ${org}/${name} (${visibility})`);
      counts.created++;
    }
  }
}

// ─── Members ─────────────────────────────────────────────────────────────────

async function handleMembers(adapter, config, repo, members, dryRun) {
  reporter.header('Members');

  const { org, name } = repo;

  for (const member of members) {
    reporter.step(`Checking ${member.username}...`);

    let existingRole;
    try {
      existingRole = await adapter.getMemberRole(org, name, member.username);
    } catch (e) {
      reporter.warn(`Could not check ${member.username}: ${e.message}`);
      continue;
    }

    if (existingRole === null) {
      // Not a collaborator yet
      if (dryRun) {
        reporter.dryRun(`Would add ${member.username} with role "${member.role}"`);
      } else {
        await adapter.addMember(org, name, member.username, member.role);
        reporter.success(`Added ${member.username} as "${member.role}"`);
        counts.created++;
      }
    } else if (existingRole === member.role) {
      // Already correct
      reporter.success(`${member.username} already has role "${member.role}" — no change needed`);
      counts.skipped++;
    } else {
      // Exists but wrong role
      reporter.warn(`${member.username} has role "${existingRole}", config wants "${member.role}"`);
      if (dryRun) {
        reporter.dryRun(`Would update ${member.username}: "${existingRole}" → "${member.role}"`);
      } else {
        const update = await askUpdate(
          `Update ${member.username} from "${existingRole}" → "${member.role}"?`
        );
        if (update) {
          await adapter.addMember(org, name, member.username, member.role);
          reporter.success(`Updated ${member.username} to "${member.role}"`);
          counts.updated++;
        } else {
          reporter.info(`Skipped ${member.username}`);
          counts.skipped++;
        }
      }
    }
  }
}

// ─── Branches ────────────────────────────────────────────────────────────────

async function handleBranches(adapter, config, repo, branches, dryRun) {
  reporter.header('Branches');

  const { org, name } = repo;

  for (const branch of branches) {
    reporter.step(`Checking branch "${branch.name}"...`);

    // Create branch if missing
    const branchExists = await adapter.branchExists(org, name, branch.name);
    if (!branchExists) {
      if (dryRun) {
        reporter.dryRun(`Would create branch: "${branch.name}"`);
      } else {
        await adapter.createBranch(org, name, branch.name);
        reporter.success(`Created branch "${branch.name}"`);
        counts.created++;
      }
    } else {
      reporter.info(`Branch "${branch.name}" already exists`);
    }

    // Handle protection
    const hasProtection =
      branch.protection && branch.protection !== false && typeof branch.protection === 'object';

    if (!hasProtection) {
      reporter.info(`No protection configured for "${branch.name}" — skipping`);
      continue;
    }

    reporter.step(`Checking protection rules on "${branch.name}"...`);
    const existingProtection = await adapter.getBranchProtection(org, name, branch.name);

    if (existingProtection) {
      reporter.warn(`"${branch.name}" already has protection rules`);
      if (dryRun) {
        reporter.dryRun(`Would ask: overwrite protection rules on "${branch.name}"?`);
      } else {
        const protectionDesc = describeProtection(branch.protection);
        const update = await askUpdate(
          `Overwrite protection on "${branch.name}" with: ${protectionDesc}?`
        );
        if (update) {
          await adapter.setBranchProtection(org, name, branch.name, branch.protection);
          reporter.success(`Updated protection on "${branch.name}"`);
          counts.updated++;
        } else {
          reporter.info(`Skipped protection on "${branch.name}"`);
          counts.skipped++;
        }
      }
    } else {
      if (dryRun) {
        reporter.dryRun(`Would set protection on "${branch.name}": ${describeProtection(branch.protection)}`);
      } else {
        await adapter.setBranchProtection(org, name, branch.name, branch.protection);
        reporter.success(`Set protection on "${branch.name}"`);
        counts.created++;
      }
    }
  }
}

function describeProtection(protection) {
  const parts = [];
  if (protection.require_pr_reviews) parts.push('require PR');
  if (protection.required_approvals) parts.push(`${protection.required_approvals} approvals`);
  if (protection.dismiss_stale_reviews) parts.push('dismiss stale');
  return parts.join(', ') || 'no rules';
}

module.exports = { run };
