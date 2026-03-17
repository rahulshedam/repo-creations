# repo-bootstrap

Automate GitHub and Bitbucket repo setup from a single config file.  
Creates repos, adds team members, creates branches, and sets branch protection rules.  
Fully idempotent — re-run any time to bring repos in line with your config.

## Quick start

1. Copy an example config (`github-config.yml` or `bitbucket-config.yml`) to e.g. `my-config.yml`.
2. Set **auth** (token; for Bitbucket also username) and **repo** or **repos** (org, name per repo) in that file. **Do not commit config files that contain real tokens.**
3. Run: `npm install`, then `node bin/index.js --config my-config.yml --dry-run` (preview), then without `--dry-run` to apply.
4. Optional: add `members` and `branches` to the same YAML (examples in "Config file" below).

## Requirements

- Node.js 16+

## Setup

1. **Clone and install** (if running from source):
   ```bash
   cd AutomateRepoCreation
   npm install
   ```

2. **Create your config** from the example:
   - Copy `github-config.yml` or `bitbucket-config.yml` to a new file (e.g. `my-config.yml`).
   - Set `auth.token` (and for Bitbucket, `auth.username`) to real credentials.  
   **Do not commit config files that contain real tokens.** Use a local file or env-based secrets.

3. **Run** (from project root):
   ```bash
   node bin/index.js --config my-config.yml --dry-run   # preview
   node bin/index.js --config my-config.yml             # apply
   ```
   Or use `npx repo-bootstrap` if the package is linked or published.

## Usage

```bash
# Run directly — no install required
npx repo-bootstrap --config github-config.yml

# Preview what will happen without touching anything
npx repo-bootstrap --config github-config.yml --dry-run

# Bitbucket works the same way
npx repo-bootstrap --config bitbucket-config.yml --dry-run
```

## Config file

Everything goes in one YAML file — token, provider, repo settings, members, and branches.

### What you need to set

- **Required:** `provider`, `auth.token` (and for Bitbucket `auth.username`), and either:
  - **Single repo:** `repo` with `org`, `name` (and optionally `visibility`, `description`), or
  - **Multiple repos:** `repos` — array of `{ org, name, visibility?, description? }`. Shared `members` and `branches` apply to all; each repo can override with its own `members` or `branches`.
- **Optional:** `members` (list of username + role), `branches` (list of name + protection), `branch_restrictions`.

### GitHub

```yaml
provider: github

auth:
  token: ghp_your_token_here       # Scopes needed: repo, admin:org

repo:
  org: my-company                  # org name or your username
  name: payments-service
  visibility: private              # private | public
  description: "My service"

members:
  # Roles: admin | push | pull
  - username: alice
    role: admin
  - username: bob
    role: push

branches:
  - name: main
    protection:
      require_pr_reviews: true
      required_approvals: 2
      dismiss_stale_reviews: true

  - name: develop
    protection:
      require_pr_reviews: true
      required_approvals: 1
      dismiss_stale_reviews: false

  - name: staging
    protection: false              # no restrictions
```

### Bitbucket

```yaml
provider: bitbucket

auth:
  username: your-bitbucket-username
  token: your_app_password         # App Password, not account password
                                   # Create at: Settings → App passwords
                                   # Scopes: Repositories (admin), Account (read)

repo:
  org: my-workspace                # workspace slug
  name: payments-service
  visibility: private
  description: "My service"

members:
  # Roles: admin | write | read
  - username: alice
    role: admin
  - username: bob
    role: write

branches:
  - name: main
    protection:
      require_pr_reviews: true
      required_approvals: 2
      dismiss_stale_reviews: true
```

## Idempotency

Running the tool multiple times is safe. For each resource it finds:

- **Does not exist** → creates it
- **Exists, matches config** → skips with a success message
- **Exists, differs from config** → asks you interactively whether to update

This means you can run the same config against 50 repos to make their branch protection rules uniform, and it will only prompt where there are actual differences.

## Dry run

Always do a dry run first on an unfamiliar repo:

```bash
npx repo-bootstrap --config my-config.yml --dry-run
```

It prints every action it *would* take without calling any API.

## Branch protection options

| Field | Type | Description |
|---|---|---|
| `require_pr_reviews` | boolean | Block direct pushes, require a PR |
| `required_approvals` | number | Minimum number of approvals before merge |
| `dismiss_stale_reviews` | boolean | Reset approvals when new commits are pushed |

Set `protection: false` on a branch to skip protection entirely.

## Token permissions

**GitHub** — Create a Personal Access Token (classic) with:
- `repo` — full repo access
- `admin:org` — manage org members

**Bitbucket** — Create an App Password at Settings → App passwords with:
- Repositories: Read, Write, Admin
- Account: Read

## Adding Bitbucket extension in future

The codebase uses a provider adapter pattern — `GitHubAdapter` and `BitbucketAdapter` share the same interface. Adding a new provider means adding a new file in `src/adapters/` and adding a case in the orchestrator's `createAdapter()` function. No other code changes needed.
