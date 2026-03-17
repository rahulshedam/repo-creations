'use strict';

const axios = require('axios');

class BitbucketAdapter {
  constructor(token, username) {
    // Bitbucket uses Basic Auth: username + app password (token)
    this.client = axios.create({
      baseURL: 'https://api.bitbucket.org/2.0',
      auth: { username, password: token },
      headers: { 'Content-Type': 'application/json' },
    });
  }

  // ─── Repo ────────────────────────────────────────────────────────────────────

  async repoExists(workspace, slug) {
    try {
      await this.client.get(`/repositories/${workspace}/${slug}`);
      return true;
    } catch (e) {
      if (e.response?.status === 404) return false;
      throw this._wrap(e, 'checking repo');
    }
  }

  async createRepo(workspace, slug, { visibility, description }) {
    try {
      await this.client.post(`/repositories/${workspace}/${slug}`, {
        scm: 'git',
        is_private: visibility === 'private',
        description: description || '',
      });
    } catch (e) {
      throw this._wrap(e, 'creating repo');
    }
  }

  async updateRepo(workspace, slug, { visibility, description }) {
    try {
      await this.client.put(`/repositories/${workspace}/${slug}`, {
        is_private: visibility === 'private',
        description: description || '',
      });
    } catch (e) {
      throw this._wrap(e, 'updating repo');
    }
  }

  // ─── Members ─────────────────────────────────────────────────────────────────

  async getMemberRole(workspace, repo, username) {
    try {
      const { data } = await this.client.get(
        `/repositories/${workspace}/${repo}/permissions-config/users/${username}`
      );
      return data.permission; // admin, write, read
    } catch (e) {
      if (e.response?.status === 404) return null;
      throw this._wrap(e, `getting role for ${username}`);
    }
  }

  async addMember(workspace, repo, username, role) {
    // Bitbucket roles: admin, write, read
    try {
      await this.client.put(
        `/repositories/${workspace}/${repo}/permissions-config/users/${username}`,
        { permission: role }
      );
    } catch (e) {
      throw this._wrap(e, `adding member ${username}`);
    }
  }

  // ─── Branches ────────────────────────────────────────────────────────────────

  async branchExists(workspace, repo, branch) {
    try {
      await this.client.get(
        `/repositories/${workspace}/${repo}/refs/branches/${encodeURIComponent(branch)}`
      );
      return true;
    } catch (e) {
      if (e.response?.status === 404) return false;
      throw this._wrap(e, `checking branch ${branch}`);
    }
  }

  async createBranch(workspace, repo, branch) {
    try {
      // Get default branch hash to branch from
      const { data: repoData } = await this.client.get(
        `/repositories/${workspace}/${repo}`
      );
      const defaultBranch = repoData.mainbranch?.name || 'main';

      const { data: branchData } = await this.client.get(
        `/repositories/${workspace}/${repo}/refs/branches/${encodeURIComponent(defaultBranch)}`
      );

      await this.client.post(`/repositories/${workspace}/${repo}/refs/branches`, {
        name: branch,
        target: { hash: branchData.target.hash },
      });
    } catch (e) {
      throw this._wrap(e, `creating branch ${branch}`);
    }
  }

  // ─── Branch Protection ───────────────────────────────────────────────────────

  async getBranchProtection(workspace, repo, branch) {
    try {
      const { data } = await this.client.get(
        `/repositories/${workspace}/${repo}/branch-restrictions`
      );
      // Filter restrictions that apply to this branch pattern
      const matching = (data.values || []).filter(r => r.pattern === branch);
      return matching.length > 0 ? matching : null;
    } catch (e) {
      if (e.response?.status === 404) return null;
      throw this._wrap(e, `getting protection for ${branch}`);
    }
  }

  async setBranchProtection(workspace, repo, branch, protection) {
    const {
      require_pr_reviews = false,
      required_approvals = 1,
      dismiss_stale_reviews = false,
    } = protection;

    // Remove all existing restrictions for this branch first (clean slate)
    const existing = await this.getBranchProtection(workspace, repo, branch);
    if (existing) {
      for (const r of existing) {
        try {
          await this.client.delete(
            `/repositories/${workspace}/${repo}/branch-restrictions/${r.id}`
          );
        } catch (e) {
          // Best effort — continue if one delete fails
        }
      }
    }

    const restrictions = [];

    if (require_pr_reviews) {
      // Prevent direct pushes — forces PR workflow
      restrictions.push({
        kind: 'push',
        pattern: branch,
        users: [],
        groups: [],
      });

      // Require N approvals before merge
      restrictions.push({
        kind: 'require_approvals_to_merge',
        value: required_approvals,
        pattern: branch,
      });
    }

    if (dismiss_stale_reviews) {
      // Reset approvals when new commits are pushed
      restrictions.push({
        kind: 'reset_pullrequest_approvals_on_change',
        pattern: branch,
      });
    }

    try {
      for (const restriction of restrictions) {
        await this.client.post(
          `/repositories/${workspace}/${repo}/branch-restrictions`,
          restriction
        );
      }
    } catch (e) {
      throw this._wrap(e, `setting protection on ${branch}`);
    }
  }

  // ─── Helpers ─────────────────────────────────────────────────────────────────

  _wrap(e, context) {
    const msg =
      e.response?.data?.error?.message ||
      e.response?.data?.error ||
      e.message;
    return new Error(`Bitbucket error (${context}): ${msg}`);
  }
}

module.exports = { BitbucketAdapter };
