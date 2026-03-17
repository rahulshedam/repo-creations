'use strict';

const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');

function loadConfig(filePath) {
  const resolved = path.resolve(filePath);

  if (!fs.existsSync(resolved)) {
    throw new Error(`Config file not found: ${resolved}`);
  }

  let config;
  try {
    const raw = fs.readFileSync(resolved, 'utf8');
    config = yaml.load(raw);
  } catch (e) {
    throw new Error(`Failed to parse config file: ${e.message}`);
  }

  validateConfig(config);
  return config;
}

// Parse comma-separated members: "alice:admin, bob:push, charlie" (no role = default)
function parseMembersString(str, defaultRole) {
  if (typeof str !== 'string' || !str.trim()) return [];
  return str
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((part) => {
      const idx = part.indexOf(':');
      if (idx === -1) {
        return { username: part, role: defaultRole };
      }
      return {
        username: part.slice(0, idx).trim(),
        role: part.slice(idx + 1).trim(),
      };
    });
}

function validateConfig(config) {
  // Provider
  if (!config.provider) {
    throw new Error('Missing required field: provider (github | bitbucket)');
  }
  if (!['github', 'bitbucket'].includes(config.provider)) {
    throw new Error(`Invalid provider "${config.provider}". Must be "github" or "bitbucket"`);
  }

  // Auth
  if (!config.auth || !config.auth.token) {
    throw new Error('Missing required field: auth.token');
  }
  if (config.provider === 'bitbucket' && !config.auth.username) {
    throw new Error('Bitbucket requires auth.username in addition to auth.token (app password)');
  }

  // Repo(s) — support single repo or multiple repos
  if (config.repos !== undefined) {
    if (!Array.isArray(config.repos) || config.repos.length === 0) {
      throw new Error('repos must be a non-empty array');
    }
    config.repos.forEach((r, i) => {
      if (!r.name) throw new Error(`repos[${i}]: missing name`);
      if (!r.org) throw new Error(`repos[${i}]: missing org (GitHub org or Bitbucket workspace)`);
      if (r.visibility && !['private', 'public'].includes(r.visibility)) {
        throw new Error(`repos[${i}] "${r.name}": invalid visibility "${r.visibility}". Must be "private" or "public"`);
      }
    });
  } else if (config.repo) {
    // Backward compatibility: single repo → normalize to repos array
    if (!config.repo.name) throw new Error('Missing required field: repo.name');
    if (!config.repo.org) throw new Error('Missing required field: repo.org (GitHub org or Bitbucket workspace)');
    if (config.repo.visibility && !['private', 'public'].includes(config.repo.visibility)) {
      throw new Error(`Invalid repo.visibility "${config.repo.visibility}". Must be "private" or "public"`);
    }
    config.repos = [config.repo];
  } else {
    throw new Error('Missing required section: repo or repos');
  }

  const defaultRole = config.provider === 'github' ? 'pull' : 'read';
  const validRoles = config.provider === 'github' ? ['admin', 'push', 'pull'] : ['admin', 'write', 'read'];

  // Normalize per-repo members: allow comma-separated string → array
  config.repos.forEach((r) => {
    if (typeof r.members === 'string') {
      r.members = parseMembersString(r.members, defaultRole);
    }
  });

  // Validate per-repo members/branches if present
  const validateMembers = (members, ctx) => {
    if (!Array.isArray(members)) return;
    const validRoles = config.provider === 'github' ? ['admin', 'push', 'pull'] : ['admin', 'write', 'read'];
    members.forEach((m, i) => {
      if (!m.username) throw new Error(`${ctx}: members[${i}]: missing username`);
      if (!m.role) throw new Error(`${ctx}: members[${i}]: missing role`);
      if (!validRoles.includes(m.role)) {
        throw new Error(`${ctx}: members[${i}] "${m.username}": invalid role "${m.role}"`);
      }
    });
  };
  const validateBranches = (branches, ctx) => {
    if (!Array.isArray(branches)) return;
    branches.forEach((b, i) => {
      if (!b.name) throw new Error(`${ctx}: branches[${i}]: missing name`);
    });
  };
  config.repos.forEach((r, i) => {
    const ctx = `repos[${i}] "${r.name}"`;
    if (r.members && r.members.length) validateMembers(r.members, ctx);
    if (r.branches) validateBranches(r.branches, ctx);
  });

  // Members — allow array or comma-separated string: "alice:admin, bob:push, charlie"
  if (config.members !== undefined) {
    if (typeof config.members === 'string') {
      config.members = parseMembersString(config.members, defaultRole);
    }
    if (!Array.isArray(config.members)) {
      throw new Error('members must be an array or a comma-separated string (e.g. "alice:admin, bob:push")');
    }
  }

  const roleRank = (config.provider === 'github' ? { admin: 3, push: 2, pull: 1 } : { admin: 3, write: 2, read: 1 });
  const membersSeen = new Map();
  (config.members || []).forEach((m, i) => {
    if (!m.username) throw new Error(`members[${i}]: missing username`);
    if (!m.role) throw new Error(`members[${i}]: missing role`);
    if (!validRoles.includes(m.role)) {
      throw new Error(
        `members[${i}] "${m.username}": invalid role "${m.role}". ` +
        `Valid roles for ${config.provider}: ${validRoles.join(', ')}`
      );
    }
    const existing = membersSeen.get(m.username);
    if (!existing || roleRank[m.role] > roleRank[existing.role]) {
      membersSeen.set(m.username, { username: m.username, role: m.role });
    }
  });
  config.members = Array.from(membersSeen.values());

  // Branch restrictions (optional)
  if (config.branch_restrictions !== undefined) {
    if (typeof config.branch_restrictions !== 'object' || config.branch_restrictions === null) {
      throw new Error('branch_restrictions must be an object');
    }
    const br = config.branch_restrictions;
    if (br.branches_protected_from_deletion !== undefined) {
      if (!Array.isArray(br.branches_protected_from_deletion)) {
        throw new Error('branch_restrictions.branches_protected_from_deletion must be an array');
      }
      br.branches_protected_from_deletion.forEach((name, i) => {
        if (typeof name !== 'string' || !name.trim()) {
          throw new Error(`branch_restrictions.branches_protected_from_deletion[${i}] must be a non-empty string`);
        }
      });
    }
  }

  // Branches
  if (config.branches !== undefined && !Array.isArray(config.branches)) {
    throw new Error('branches must be an array');
  }

  (config.branches || []).forEach((b, i) => {
    if (!b.name) throw new Error(`branches[${i}]: missing name`);
    if (b.protection && b.protection !== false && typeof b.protection === 'object') {
      const p = b.protection;
      if (p.required_approvals !== undefined && typeof p.required_approvals !== 'number') {
        throw new Error(`branches[${i}] "${b.name}": required_approvals must be a number`);
      }
      if (p.required_approvals !== undefined && p.required_approvals < 1) {
        throw new Error(`branches[${i}] "${b.name}": required_approvals must be at least 1`);
      }
      if (p.allow_direct_commits !== undefined && typeof p.allow_direct_commits !== 'boolean') {
        throw new Error(`branches[${i}] "${b.name}": allow_direct_commits must be a boolean`);
      }
      if (p.allowed_merge_users !== undefined) {
        if (!Array.isArray(p.allowed_merge_users)) {
          throw new Error(`branches[${i}] "${b.name}": allowed_merge_users must be an array`);
        }
        p.allowed_merge_users.forEach((u, j) => {
          if (typeof u !== 'string' || !u.trim()) {
            throw new Error(`branches[${i}] "${b.name}".allowed_merge_users[${j}] must be a non-empty string`);
          }
        });
      }
      if (p.default_reviewers !== undefined) {
        if (!Array.isArray(p.default_reviewers)) {
          throw new Error(`branches[${i}] "${b.name}": default_reviewers must be an array`);
        }
        p.default_reviewers.forEach((u, j) => {
          if (typeof u !== 'string' || !u.trim()) {
            throw new Error(`branches[${i}] "${b.name}".default_reviewers[${j}] must be a non-empty string`);
          }
        });
      }
    }
  });
}

module.exports = { loadConfig };
