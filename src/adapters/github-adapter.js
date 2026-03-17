'use strict';

const { Octokit } = require('@octokit/rest');

class GitHubAdapter {
  constructor(token) {
    this.client = new Octokit({ auth: token });
  }

  // ─── Repo ───────────────────────────────────────────────────────────────────

  async repoExists(org, name) {
    try {
      await this.client.repos.get({ owner: org, repo: name });
      return true;
    } catch (e) {
      if (e.status === 404) return false;
      throw this._wrap(e, 'checking repo');
    }
  }

  async createRepo(org, name, { visibility, description }) {
    const isPrivate = visibility === 'private';
    try {
      // Try org first
      await this.client.repos.createInOrg({
        org,
        name,
        description,
        private: isPrivate,
        auto_init: true,
      });
    } catch (e) {
      if (e.status === 404 || e.status === 422) {
        // Fall back to personal repo
        await this.client.repos.createForAuthenticatedUser({
          name,
          description,
          private: isPrivate,
          auto_init: true,
        });
      } else {
        throw this._wrap(e, 'creating repo');
      }
    }
  }

  async updateRepo(org, name, { visibility, description }) {
    try {
      await this.client.repos.update({
        owner: org,
        repo: name,
        private: visibility === 'private',
        description,
      });
    } catch (e) {
      throw this._wrap(e, 'updating repo');
    }
  }

  // ─── Members ─────────────────────────────────────────────────────────────────

  async getMemberRole(org, repo, username) {
    try {
      const { data } = await this.client.repos.getCollaboratorPermissionLevel({
        owner: org,
        repo,
        username,
      });
      // GitHub returns: admin, write, read, none
      // Map to config roles: admin, push, pull
      const map = { admin: 'admin', write: 'push', read: 'pull', none: null };
      return map[data.permission] ?? null;
    } catch (e) {
      if (e.status === 404) return null;
      throw this._wrap(e, `getting role for ${username}`);
    }
  }

  async addMember(org, repo, username, role) {
    // GitHub API uses: pull, push, admin, maintain, triage
    const permMap = { admin: 'admin', push: 'push', pull: 'pull' };
    try {
      await this.client.repos.addCollaborator({
        owner: org,
        repo,
        username,
        permission: permMap[role],
      });
    } catch (e) {
      throw this._wrap(e, `adding member ${username}`);
    }
  }

  // ─── Branches ───────────────────────────────────────────────────────────────

  async branchExists(org, repo, branch) {
    try {
      await this.client.repos.getBranch({ owner: org, repo, branch });
      return true;
    } catch (e) {
      if (e.status === 404) return false;
      throw this._wrap(e, `checking branch ${branch}`);
    }
  }

  async createBranch(org, repo, branch) {
    try {
      // Get the default branch's SHA to branch from
      const { data: repoData } = await this.client.repos.get({ owner: org, repo });
      const { data: ref } = await this.client.git.getRef({
        owner: org,
        repo,
        ref: `heads/${repoData.default_branch}`,
      });
      await this.client.git.createRef({
        owner: org,
        repo,
        ref: `refs/heads/${branch}`,
        sha: ref.object.sha,
      });
    } catch (e) {
      throw this._wrap(e, `creating branch ${branch}`);
    }
  }

  // ─── Branch Protection ───────────────────────────────────────────────────────

  async getBranchProtection(org, repo, branch) {
    try {
      const { data } = await this.client.repos.getBranchProtection({
        owner: org,
        repo,
        branch,
      });
      return data;
    } catch (e) {
      if (e.status === 404) return null;
      throw this._wrap(e, `getting protection for ${branch}`);
    }
  }

  async setBranchProtection(org, repo, branch, protection) {
    const {
      require_pr_reviews = false,
      required_approvals = 1,
      dismiss_stale_reviews = false,
    } = protection;

    try {
      await this.client.repos.updateBranchProtection({
        owner: org,
        repo,
        branch,
        required_status_checks: null,
        enforce_admins: false,
        required_pull_request_reviews: require_pr_reviews
          ? {
              required_approving_review_count: required_approvals,
              dismiss_stale_reviews,
            }
          : null,
        restrictions: null,
      });
    } catch (e) {
      throw this._wrap(e, `setting protection on ${branch}`);
    }
  }

  // ─── Helpers ─────────────────────────────────────────────────────────────────

  _wrap(e, context) {
    const msg = e.response?.data?.message || e.message;
    return new Error(`GitHub error (${context}): ${msg}`);
  }
}

module.exports = { GitHubAdapter };
