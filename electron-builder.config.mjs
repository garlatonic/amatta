import { windowsAppId } from './src/main/windows-identity.mjs';

export default {
  appId: windowsAppId,
  electronFuses: {
    runAsNode: false,
    enableNodeOptionsEnvironmentVariable: false,
    enableEmbeddedAsarIntegrityValidation: true,
    onlyLoadAppFromAsar: true,
  },
  directories: { output: 'release' },
  asarUnpack: ['src/main/focus-terminal.ps1'],
  files: [
    'dist/**/*', 'src/main/**/*', 'src/preload/**/*', 'src/adapters/*/hook.mjs', 'src/domain/**/*.mjs',
    'src/adapters/codex/app-server.mjs', '!node_modules/**/*', 'node_modules/ws/**/*',
  ],
  // The user's Node runtime must be able to open the Hook scripts outside app.asar.
  extraResources: [{
    from: '.', to: 'cli',
    filter: ['scripts/codex/manage-hooks.mjs', 'scripts/codex/hook-config.mjs', 'scripts/codex/forward-hook.mjs',
      'scripts/claude-code/manage-hooks.mjs', 'scripts/claude-code/hook-config.mjs', 'scripts/claude-code/forward-hook.mjs',
      'scripts/shared/*.mjs', 'src/adapters/*/hook.mjs', 'src/domain/observation.mjs'],
  }],
  win: { icon: 'src/main/amatta.ico', executableName: 'Amatta' },
  nsis: {
    oneClick: true, perMachine: false, runAfterFinish: false,
    createDesktopShortcut: false, createStartMenuShortcut: true, shortcutName: 'Amatta',
    artifactName: 'Amatta-Setup-${version}-${arch}.${ext}',
  },
};
