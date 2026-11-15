/**
 * Architecture boundaries. Run with `pnpm depcruise`.
 * Each rule's comment states the boundary and why; CLAUDE.md "Rules" has the summary.
 * @type {import('dependency-cruiser').IConfiguration}
 */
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
        'packages/core is plain TypeScript: no frameworks, runtimes, vendor SDKs, database or other workspace packages. Depend on an interface in core and implement it in packages/adapters.',
      from: { path: '^packages/core/src', pathNot: '\\.test\\.ts$' },
      to: {
        pathNot: ['^packages/core/src'],
        dependencyTypesNot: ['type-only'],
      },
    },
    {
      name: 'core-types-stay-pure',
      severity: 'error',
      comment:
        'Even type-only imports in core may not reach outside core (vitest allowed in tests).',
      from: { path: '^packages/core/src', pathNot: '\\.test\\.ts$' },
      to: { path: '^(apps|packages/(db|adapters))/' },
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
      comment: 'packages/db holds schema and client only; no domain logic or adapters.',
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
