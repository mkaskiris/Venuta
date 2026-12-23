/**
 * Architecture boundaries. Run with `pnpm depcruise`.
 * Each rule's comment states the boundary and why; AGENTS.md "Rules" has the summary.
 * @type {import('dependency-cruiser').IConfiguration}
 */
// Folders under packages/core/src and packages/db/src that are infrastructure, not modules.
const infra = '(images|mail|payments|testing|schema)'
// Modules from the bottom up. Each may import only the ones before it, so modules
// can't depend on each other in a loop (docs/adr/0001-layering.md). Reordering needs
// the developer's sign-off.
const modules = ['identity', 'organization', 'event']
const moduleDir = (name) => `^packages/(core|db)/src/${name}/`
const anyModule = '^packages/(core|db)/src/([^/]+)/'

module.exports = {
  forbidden: [
    {
      name: 'no-circular',
      severity: 'error',
      comment: 'Circular dependencies make modules impossible to reason about in isolation.',
      from: {},
      to: { circular: true },
    },
    {
      name: 'core-stays-pure',
      severity: 'error',
      comment:
        'packages/core holds services: business rules and Zod schemas (docs/adr/0001-layering.md). At runtime it may import packages/db (repositories and types) and pure libraries without I/O that docs/STACK.md lists, added to pathNot below (today `zod` and `temporal-polyfill`). Everything else is forbidden, including `drizzle-orm` (queries belong in repositories), frameworks and vendor SDKs; depend on an interface in core and implement it in packages/adapters.',
      from: { path: '^packages/core/src', pathNot: '\\.test\\.ts$' },
      to: {
        pathNot: [
          '^packages/core/src',
          '^packages/db/src',
          'node_modules/(zod|temporal-polyfill)/',
        ],
        dependencyTypesNot: ['type-only'],
      },
    },
    {
      name: 'rules-stay-off-the-server',
      severity: 'error',
      comment:
        'Browser code imports `@venuta/core/rules` (docs/adr/0001-layering.md), so nothing it reaches, even by a type-only import, may lead to packages/db. The web build separately denies the core root and packages/db in browser code (apps/web/vite.config.ts).',
      from: { path: '^packages/core/src/rules\\.ts$' },
      to: { path: '^packages/db/', reachable: true },
    },
    {
      name: 'core-types-stay-pure',
      severity: 'error',
      comment:
        'Even type-only imports in core may not reach apps or adapters; packages/db types are allowed (vitest allowed in tests).',
      from: { path: '^packages/core/src', pathNot: '\\.test\\.ts$' },
      to: { path: '^(apps|packages/adapters)/' },
    },
    {
      name: 'apps-go-through-core',
      severity: 'error',
      comment:
        'Controllers (oRPC procedures, routes) call core services, never repositories directly (docs/adr/0001-layering.md). Importing packages/db schema, as the Better Auth adapter does, is allowed.',
      from: { path: '^apps/' },
      to: { path: '^packages/db/src/.+\\.repository\\.ts$' },
    },
    {
      name: 'modules-import-through-index',
      severity: 'error',
      comment:
        "A module (a folder under packages/core/src or packages/db/src, e.g. identity) may import another module only through that module's index.ts, its public API (docs/adr/0001-layering.md). images, mail, payments, testing and schema are infrastructure, not modules.",
      from: {
        path: '^packages/(core|db)/src/([^/]+)/',
        pathNot: `^packages/(core|db)/src/${infra}/`,
      },
      to: {
        path: '^packages/(core|db)/src/[^/]+/',
        pathNot: [
          '^packages/(core|db)/src/$2/',
          '^packages/(core|db)/src/[^/]+/index\\.ts$',
          '^packages/db/src/[^/]+/tables\\.ts$',
          `^packages/(core|db)/src/${infra}/`,
        ],
      },
    },
    ...modules.map((name, rank) => ({
      name: 'modules-import-lower-ranks',
      severity: 'error',
      comment: `${name} may import only the modules ranked below it in \`modules\` at the top of this file (${modules.slice(0, rank).join(', ') || 'none'}). A higher module reaches up by orchestrating, never the reverse (docs/adr/0001-layering.md).`,
      from: { path: moduleDir(name) },
      to: {
        path: anyModule,
        pathNot: [moduleDir(`(${modules.slice(0, rank + 1).join('|')})`), moduleDir(infra)],
      },
    })),
    {
      name: 'modules-are-ranked',
      severity: 'error',
      comment:
        'A module missing from `modules` at the top of this file may not import or be imported by another module. Add it at its rank (docs/adr/0001-layering.md).',
      from: { path: anyModule, pathNot: [moduleDir(`(${modules.join('|')})`), moduleDir(infra)] },
      to: { path: anyModule, pathNot: ['^packages/(core|db)/src/$2/', moduleDir(infra)] },
    },
    {
      name: 'tables-only-for-foreign-keys',
      severity: 'error',
      comment:
        "Another module's tables.ts is for foreign keys (*.schema.ts) and the Drizzle schema list only. To query its data, join a view it publishes from its index.ts (docs/adr/0001-layering.md).",
      from: {
        path: '^packages/(core|db)/src/([^/]+)/',
        pathNot: ['\\.schema\\.ts$', `^packages/db/src/${infra}/`],
      },
      to: {
        path: '^packages/db/src/[^/]+/tables\\.ts$',
        pathNot: '^packages/db/src/$2/',
      },
    },
    {
      name: 'repositories-skip-the-schema-list',
      severity: 'error',
      comment:
        "The Drizzle schema list holds every module's tables, so a repository may not import it (docs/adr/0001-layering.md).",
      from: { path: '\\.repository\\.ts$' },
      to: { path: '^packages/db/src/schema/' },
    },
    {
      name: 'repositories-import-db-root-as-types',
      severity: 'error',
      comment:
        'The db root re-exports the schema list as `schema`, so a repository imports it only with `import type` (for `Db`) (docs/adr/0001-layering.md).',
      from: { path: '\\.repository\\.ts$' },
      to: { path: '^packages/db/src/index\\.ts$', dependencyTypesNot: ['type-only'] },
    },
    {
      name: 'repositories-owned-by-module',
      severity: 'error',
      comment:
        "Only a module's own core code calls its repositories; other modules go through that module's public functions (docs/adr/0001-layering.md).",
      from: { path: '^packages/core/src/([^/]+)/' },
      to: {
        path: '^packages/db/src/[^/]+/.+\\.repository\\.ts$',
        pathNot: '^packages/db/src/$1/',
      },
    },
    {
      name: 'packages-dont-import-apps',
      severity: 'error',
      comment: 'Shared packages must never depend on an app.',
      from: { path: '^packages/' },
      to: { path: '^apps/' },
    },
    {
      name: 'db-only-depends-on-drivers',
      severity: 'error',
      comment:
        'packages/db holds schema, client, migrations and repositories; no domain logic or adapters.',
      from: { path: '^packages/db/src' },
      to: { path: '^(packages/(core|adapters)|apps)/' },
    },
    {
      name: 'adapters-dont-import-db-or-apps',
      severity: 'error',
      comment:
        'Adapters implement core interfaces; they do not reach into the database package or apps.',
      from: { path: '^packages/adapters/src' },
      to: { path: '^(packages/db|apps)/' },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: { path: ['routeTree\\.gen\\.ts$', 'src/paraglide/'] },
    tsPreCompilationDeps: true,
    combinedDependencies: true,
    // resolves the web app's `#/*` imports
    tsConfig: { fileName: 'tsconfig.depcruise.json' },
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'require', 'node', 'default', 'types'],
      mainFields: ['module', 'main', 'types', 'typings'],
    },
  },
}
