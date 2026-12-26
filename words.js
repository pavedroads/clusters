// Every word that more than one repository uses, once. Nobody writes a second list.
// Words that a file holds (types, tiers, roles and so on) stand here too, and a test compares them with the schemas.

/** @template {string} K @template V @param {Record<K, V>} map */
const keysOf = map => /** @type {K[]} */ (Object.keys(map))

// ---------------------------------------------------------------- the files

export const apiVersion = 'pavedroads.dev/v1'
export const organisation = 'pavedroads'

/** Kinds of file that begin with apiVersion and kind, and the contract that describes each one. */
export const kinds = /** @type {const} */ ({
  App: 'app-file', Cell: 'cell-file', Team: 'team-file', Partner: 'partner-and-exception', Exception: 'partner-and-exception',
  Image: 'image-file', Agent: 'agent-card', Rule: 'rule-card', Path: 'path-contract', Request: 'pave-api', RunRecord: 'run-record'
})

export const environments = /** @type {const} */ (['development', 'staging', 'production'])
export const tiers = /** @type {const} */ (['critical', 'standard', 'low'])
export const dataWords = /** @type {const} */ (['public', 'internal', 'confidential'])
export const componentTypes = /** @type {const} */ (['api', 'web', 'worker', 'job', 'custom'])
export const resourceTypes = /** @type {const} */ (['database', 'topic', 'files'])
export const sizes = /** @type {const} */ (['small', 'medium', 'large'])
/** Who may come in besides apps, team/NAME and partner/NAME. */
export const everybodyWords = /** @type {const} */ (['public', 'staff', 'agents'])
export const longestName = 20

export const roles = /** @type {const} */ (['engineer', 'approver', 'product', 'platform', 'security'])
/** These two roles stand only in the file of the team with the same name. */
export const rolesOfOneTeam = /** @type {const} */ (['platform', 'security'])

/** What nobody wrote is filled in with these. */
export const defaults = /** @type {const} */ ({
  copies: { development: 1, staging: 1, production: 2, preview: 1 },
  size: 'small',
  availability: { critical: '99.9%', standard: '99.5%', low: '99%' },
  within: { api: '1 s', web: '2.5 s', worker: '1 minute', job: '1 hour', custom: '1 s' }
})

export const imageUses = /** @type {const} */ (['base', 'tool', 'as-is'])
export const rulePlaces = /** @type {const} */ (['pull-request', 'staging', 'release', 'start', 'while-it-runs', 'every-day'])
export const agentLevels = /** @type {const} */ ([0, 1, 2, 3])
/** All that a card can allow. A yes, a secret, a shell, a rule, a right or a partner is never among them. */
export const agentMay = /** @type {const} */ (['read-code', 'read-records', 'read-logs', 'answer', 'comment', 'open-issue', 'open-pull-request', 'run-checks', 'merge', 'ask-for-release'])
export const noSecondPerson = 'no second person'

// ---------------------------------------------------------------- repositories

/** Others install what these seven make, so they have versions. Shared file: tool.yml. */
export const tools = /** @type {const} */ (['platform-agents', 'platform-archetypes', 'platform-cli', 'platform-clusters', 'platform-workflows', 'security-guardrails', 'security-scanning'])
/** No versions here, main is the truth. Shared file: repository.yml. Every repository team-NAME belongs to them too. */
export const plain = /** @type {const} */ (['.github', 'company-handbook', 'company-org', 'company-specs', 'platform-deployments', 'platform-images', 'security-scanning-results'])
/** What our repositories hold, in one word, and three things of ours with a name of their own: `pave` lives in platform-cli, `golden-paths` in platform-archetypes, and `porthos`, our scanner, in security-scanning. No app is called so. Some of these names are images in our own store, and nobody should take one thing for the other. */
export const ourThings = /** @type {readonly string[]} */ ([...[...tools, ...plain].map(name => name.replace(/^(company|platform|security)-/, '')), 'golden-paths', 'pave', 'porthos'])

/** Which shared file a repository has to call follows from its name alone. @param {string} repository @returns {'tool.yml' | 'repository.yml' | 'app.yml'} */
export function sharedFileOf(repository) {
  if (/** @type {readonly string[]} */ (tools).includes(repository)) return 'tool.yml'
  return /** @type {readonly string[]} */ (plain).includes(repository) || repository.startsWith('team-') ? 'repository.yml' : 'app.yml'
}

/** Programs of ours whose image is called like none of `ourThings`: `images:` in the tool.yaml of platform-cli and platform-clusters, and those of security-guardrails and security-scanning. Our own store keeps the image of an app under the app's name, so an app called `people` would lie in the place of our sign-in. */
export const programs = /** @type {const} */ (['agents-place', 'blocked', 'by-hand', 'last-check-test', 'letterbox', 'look', 'look-door', 'outward', 'pave-approval', 'people', 'portal', 'porthos-test', 'staff-door'])

/** No app, component or resource can be called like one of these words. `constructor`: JavaScript finds it in every map, although nobody wrote it there. `k3s`: the clusters take a pass with this name for their own. */
export const takenWords = /** @type {readonly string[]} */ ([...everybodyWords, 'partner', 'team', 'all', 'default', ...environments, 'preview', 'constructor', 'k3s', 'door'])
/** OpenRiti's own objects end like this, so no component or resource can. */
export const takenEndings = /** @type {const} */ (['-next', '-rw', '-ro', '-r'])
/** Can no app be called so? It is a word, a repository or a program of ours, or begins like a repository. @param {string} name */
export const isTakenForApps = name => [...takenWords, ...tools, ...plain, ...ourThings, ...programs].includes(name) || /^(team|product|app|company|platform|security)-/.test(name)

/** The repository of the shared build, whose name stands in each of its signatures. Up to v1.1.0 it was called workflows, and what those versions signed still runs. @param {string} version */
export const buildHome = version => (/^v1\.[01]\.\d+$/.test(version) ? 'workflows' : 'platform-workflows')

/** The repository of an app: product-api-payments. @param {string} type one of componentTypes: what the app was made as, for good @param {string} app */
export const appRepository = (type, app) => `product-${type}-${app}`
/** What stands before the app in the name of its repository. Up to 25 December 2026 it was app-<type>-, and before that nothing. What was built then still runs. */
const front = new RegExp(`^(?:product|app)-(${componentTypes.join('|')})-(?=.)`)
/**
 * The app that lives in a repository: payments for product-api-payments, and for each name that the repository had before.
 * Nothing for a repository of ours, and nothing for a name that no app can have: product-api-pave is not the app pave. @param {string} repository @returns {string | undefined}
 */
export function appOf(repository) {
  const app = withoutFront(repository)
  return /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(app) && app.length <= longestName && !isTakenForApps(app) ? app : undefined
}
/** The name behind the front, also a wrong one: `appOf` says whether an app can be called so. @param {string} repository */
export function withoutFront(repository) { return repository.replace(front, '') }

/**
 * Every name that the repository of an app has had, the newest first, such as product-api-payments. An image, a signature or
 * a record from before carries an older one, and nobody else ever gets it. Only for what is there already: whatever is made now has the first name.
 * @param {string} repository @returns {string[]}
 */
export function namesOf(repository) {
  const type = front.exec(repository)?.[1], app = appOf(repository)
  return type && app ? [appRepository(type, app), `app-${type}-${app}`, app] : [repository]
}

// ---------------------------------------------------------------- addresses

/** The one address of the demo. Everything else is made from it. */
export const address = 'pavedroads.localhost:7080'

/**
 * Every name in front of the address, and where it leads. `platform-clusters` compares its files with this list.
 * `tls`: the door only passes it on. `closed`: nothing answers there yet.
 * @type {Record<string, { to: 'door' | 'platform' | 'nonprod' | 'production' | 'files' | 'approval', port?: number, tls?: true, closed?: true, what: string }>}
 */
export const addresses = {
  '': { to: 'door', what: 'a small page that leads to all of them' },
  portal: { to: 'platform', port: 30080, what: 'the portal' },
  login: { to: 'platform', port: 30080, what: 'the sign-in' },
  api: { to: 'platform', port: 30080, what: "Pave's API" },
  openriti: { to: 'platform', port: 30080, what: "OpenRiti's own API" },
  observer: { to: 'platform', port: 31080, what: 'lines of logs, for OpenRiti' },
  metrics: { to: 'platform', port: 31080, what: 'figures come in here, and alarms are read here' },
  traces: { to: 'platform', port: 31080, what: 'traces come in here' },
  files: { to: 'files', what: 'files and copies of data' },
  approve: { to: 'approval', port: 7081, what: 'the page for a yes' },
  'cluster-gateway': { to: 'platform', port: 30443, tls: true, what: 'the link from the clusters to OpenRiti' },
  logs: { to: 'platform', port: 31443, tls: true, what: 'lines of logs come in here' },
  '<app>.development': { to: 'nonprod', port: 30080, what: 'an app in development' },
  '<app>.staging': { to: 'nonprod', port: 30080, what: 'an app in staging' },
  '<app>.production': { to: 'production', port: 30080, what: 'an app in production' },
  '<app>.staff.development': { to: 'nonprod', port: 30081, what: 'a page for our own people, behind the sign-in' },
  '<app>.staff.staging': { to: 'nonprod', port: 30081, what: 'a page for our own people, behind the sign-in' },
  '<app>.staff.production': { to: 'production', port: 30081, what: 'a page for our own people, behind the sign-in' }
}

/** Where images lie. Cells take them from `signed` only. */
export const stores = /** @type {const} */ ({ registry: 'ghcr.io/pavedroads', signed: 'store.pavedroads.internal/pavedroads', images: 'images:5000' })

/** http://portal.pavedroads.localhost:7080 @param {string} name @param {string} [at] */
export const addressOf = (name, at = address) => `http://${name ? `${name}.` : ''}${at}`
/** http://refunds.staging.pavedroads.localhost:7080 @param {string} app @param {string} environment @param {string} [at] */
export const appAddress = (app, environment, at = address) => addressOf(`${app}.${environment}`, at)
/** The page for a yes: of a run record, or of a pull request. @param {string} recordOrRepository @param {number} [number] @param {string} [at] */
export const requestPage = (recordOrRepository, number, at = address) => `${addressOf('approve', at)}/requests/${recordOrRepository}${number ? `/${number}` : ''}`

/** Our name on the internet. The types of signed statements and the `$id` of each schema begin with it, for good: nobody has to open them. */
export const site = 'https://pavedroads.dev'
/** Where people open the handbook. Every no, every alarm and every signed statement names a page there. Write `site` here on the day the owner has set the name records of pavedroads.dev. */
export const handbook = 'https://pavedroads.github.io/company-handbook'
/** Words for a no that is no rule: /no/<word>/. */
export const noWords = /** @type {const} */ ([
  'not-a-word', 'name-is-taken', 'name-does-not-fit', 'not-found', 'already-under-way', 'door-is-closed', 'still-called', 'type-is-for-good', 'looks-like-a-secret',
  'sign-in-again', 'not-your-role', 'nobody-else-read-it', 'an-agent-never-says-yes',
  'over-the-budget', 'not-healthy-yet', 'nobody-looked-at-it', 'calls-an-app-that-is-not-there', 'too-old-to-go-back-to', 'would-be-lost', 'something-private', 'base-not-ours', 'action-without-commit', 'a-key-got-out',
  'our-turn', 'not-ready-yet', 'too-many-calls', 'not-looked'
])
/** Words for an alarm: /alarms/<word>/. */
export const alarmWords = /** @type {const} */ ([
  'calls-fail', 'calls-are-slow', 'no-copy-ready', 'page-does-not-open', 'message-waits', 'job-did-not-end', 'no-figures', 'pave-is-silent', 'start-without-permit-worked', 'many-blocked-calls',
  'commit-came-past-us', 'timed-run-missing', 'strong-account-used', 'blocked-image-runs', 'blocked-list-not-read', 'nobody-looks', 'copies-stopped'
])
/** The page for people: pageOf.rule('SEC-04') is <handbook>/rules/sec-04/. */
export const pageOf = {
  /** @param {string} rule */ rule: rule => `${handbook}/rules/${rule.toLowerCase()}/`,
  /** @param {string} word one of noWords */ no: word => `${handbook}/no/${word}/`,
  /** @param {string} word one of alarmWords */ alarm: word => `${handbook}/alarms/${word}/`,
  /** @param {string} path */ path: path => `${handbook}/paths/${path}/`,
  /** @param {string} contract a folder of contracts/ */ contract: contract => `${handbook}/schemas/${contract}/v1/`
}

export const signIn = /** @type {const} */ ({
  realm: 'pavedroads',
  /** Every client of the sign-in, and for whom its pass is good. */
  clients: {
    pave: { audience: ['pave'], minutes: 10 }, approval: { audience: ['pave-approval'], minutes: 10 },
    portal: { audience: ['openriti', 'pave'], minutes: 4 }, 'portal-catalog': { audience: ['openriti'], minutes: 4 }, riti: { audience: ['openriti'], minutes: 4 },
    observer: { audience: ['openriti'], minutes: 4 }, 'pave-api': { audience: ['openriti'], minutes: 4 },
    people: { audience: ['admin'], minutes: 10 }, 'sign-in-settings': { audience: ['admin'], minutes: 10 }
  }
})

/** Groups that the sign-in makes from company-org, besides one for each team. A person gets `me-` and their name, and one for each team and role, such as checkout-approver. */
export const groups = /** @type {const} */ ({ everybody: 'everyone', onCall: 'on-call', guests: 'guests', me: 'me-' })
/** Would a team with this name give its people the rights of another group? @param {string} name */
export const isTakenForTeams = name => [groups.everybody, groups.onCall, groups.guests, ...takenWords].includes(name) || name.startsWith(groups.me) || roles.some(role => name.endsWith(`-${role}`))

/** Namespaces of ours in each cluster. Everything else counts as a cell. */
export const namespaces = /** @type {const} */ ({
  platform: ['kube-system', 'kyverno', 'cert-manager', 'openbao', 'cnpg-system', 'flux-system', 'openriti-control-plane', 'openriti-observability-plane', 'sign-in', 'pave', 'check', 'agents', 'agent-tasks', 'agents-check'],
  nonprod: ['kube-system', 'kyverno', 'cert-manager', 'external-secrets', 'openbao', 'cnpg-system', 'data', 'flux-system', 'openriti-data-plane', 'openriti-observability-plane', 'check', 'check-staging', 'outward', 'look-door'],
  production: ['kube-system', 'kyverno', 'cert-manager', 'external-secrets', 'openbao', 'cnpg-system', 'data', 'flux-system', 'openriti-data-plane', 'openriti-observability-plane', 'check', 'outward', 'by-hand', 'look-door']
})

// ---------------------------------------------------------------- GitHub

/** Our five Apps. On GitHub each name begins with "pavedroads-". */
export const githubApps = /** @type {const} */ ({ pave: 6385407, 'pave-approval': 6385411, 'org-admin': 6385413, 'org-settings': 6385415, porthos: 6385416 })
/** The one check that a rule on main asks for. Only the App pave-approval can set it. */
export const approvalCheck = 'approval'
/** Our own check, as GitHub shows it. */
export const ownChecks = /** @type {const} */ ({ 'app.yml': 'app / check', 'tool.yml': 'tool / check', 'repository.yml': 'repository / check' })
/** size: of a change. alarm: something rings. holds: a finding that stops a release. keyIsChanged: a person has seen that a key which got out is refused now. */
export const labels = /** @type {const} */ ({ size: ['patch', 'minor', 'major'], alarm: 'alarm', holds: 'holds', keyIsChanged: 'key-is-changed' })
/** GitHub's own words for a release, and what they say here. */
export const releaseWords = /** @type {const} */ (['Draft', 'Pre-release', 'Latest'])
/** Pave starts a workflow of ours with one of these events, and nothing else does. */
export const events = /** @type {const} */ ({ people: 'company-org', settings: 'company-org', look: 'security-scanning', release: 'a tool', site: 'company-handbook', tests: 'platform-agents' })
/** The branch of a pull request that Pave opened. @param {string} record */
export const branchOf = record => `pave/${record}`
/** Last lines of a text that Pave or a build writes on GitHub, read back by the others. */
export const lines = /** @type {const} */ ({ image: 'Image: ', commit: 'Commit: ', record: 'Run record: ', wentBack: 'Went back: ' })
/** Commands that a workflow may ask Pave for, in pave-request.json. */
export const asks = /** @type {const} */ (['image', 'preview', 'version', 'copy', 'site', 'news'])
/** Name of the artifact, and of the one file in it. */
export const request = /** @type {const} */ ({ artifact: 'pave-request', file: 'pave-request.json' })

// ---------------------------------------------------------------- releases, records, answers

/** The hand-over between Pave, the cell maker and the release controller. */
export const release = /** @type {const} */ ({
  configMap: 'pave-release-<app>-<environment>', previewMap: 'pave-preview-<app>-pr-<number>', namespace: 'pavedroads',
  keys: { wish: 'pave-cells', state: 'pave-releases', says: 'pave-releases', ask: 'pave-api' },
  /** What the cell maker could not do: key `troubles`, a place and a sentence. */
  troublesMap: 'pave-cells',
  /** Steps of a release in production, in their order, then those of going back. */
  steps: ['new', 'closed', 'starting', 'ten', 'fifty', 'all', 'settling', 'moving', 'latest'],
  aside: ['silent', 'back', 'returning', 'returned', 'retired'],
  /** Steps everywhere else. */
  elsewhere: ['checking', 'healthy', 'unhealthy'],
  asks: ['rollback', 'gone-back', 'pause', 'resume', 'run', 'go-on', 'retire']
})

export const clusterLabels = /** @type {const} */ ({
  app: 'pavedroads.dev/app', component: 'pavedroads.dev/component', resource: 'pavedroads.dev/resource', release: 'pavedroads.dev/release', preview: 'pavedroads.dev/preview',
  gateway: 'pavedroads.dev/gateway', byHand: 'pavedroads.dev/by-hand', back: 'pavedroads.dev/back', environment: 'openriti.dev/environment'
})

/** What came out of an ask. */
export const recordStates = /** @type {const} */ (['open', 'done', 'refused', 'taken-back', 'failed', 'gone-back'])
export const recordNotes = /** @type {const} */ (['rehearsal', 'no second person'])
/** The number of a run record begins with one of these. */
export const recordPrefixes = /** @type {const} */ ({ 'R-': 'every other ask', 'P-': 'a partner', 'E-': 'an exception', 'INC-': 'an alarm, or a failure of ours' })
export const recordPattern = /^(R|P|E|INC)-[1-9][0-9]*$/

/** What the command returns for each answer of Pave. */
export const exitCodes = /** @type {const} */ ({ 200: 0, 202: 10, 400: 3, 401: 4, 403: 5, 404: 3, 409: 3, 422: 6, 503: 9 })
/** The exit codes with which a golden path can fail. */
export const failures = /** @type {const} */ ([3, 4, 5, 6, 9])

/** Signed statements about an image: the address of each type. It is a name first: whoever checks a statement compares it letter by letter. */
export const statements = /** @type {const} */ ({
  buildRecord: 'https://slsa.dev/provenance/v1',
  partsList: 'https://spdx.dev/Document/v2.3',
  copy: 'https://pavedroads.dev/evidence/copy/v1',
  ready: 'https://pavedroads.dev/evidence/ready/v1',
  permit: 'https://pavedroads.dev/evidence/permit/v1'
})

/** Every name of a team, person or thing that a sentence begins with: checkout is Checkout. @param {string} name */
export const title = name => name.charAt(0).toUpperCase() + name.slice(1)

export const words = {
  apiVersion, organisation, kinds, environments, tiers, dataWords, componentTypes, resourceTypes, sizes, everybodyWords, longestName, roles, rolesOfOneTeam, defaults, imageUses, rulePlaces,
  agentLevels, agentMay, noSecondPerson, tools, plain, ourThings, programs, takenWords, takenEndings, address, addresses, stores, site, handbook, noWords, alarmWords, signIn, groups, namespaces, githubApps, approvalCheck, ownChecks, labels, releaseWords, events, lines, asks,
  request, release, clusterLabels, recordStates, recordNotes, recordPrefixes, exitCodes, failures, statements
}

/** The kinds of file, as a list. */
export const kindNames = keysOf(kinds)
