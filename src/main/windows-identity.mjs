import { join, win32 } from 'node:path';

export const windowsAppId = 'io.github.garlatonic.amatta';
export const toastActivatorCLSID = '{AC3F809A-1632-4F29-855B-F882DE466EC1}';

// The per-user NSIS installer owns the shortcut. An unpacked copy or a
// different installation must not repoint the user's Start menu.
export function updateToastShortcut(shell, appData, exe) {
  const shortcut = join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Amatta.lnk');
  try {
    const link = shell.readShortcutLink(shortcut);
    if (win32.normalize(link.target).toLowerCase() !== win32.normalize(exe).toLowerCase()) return false;
    if (link.appUserModelId === windowsAppId && link.toastActivatorClsid?.toUpperCase() === toastActivatorCLSID) return true;
    return shell.writeShortcutLink(shortcut, 'update', {
      target: exe, appUserModelId: windowsAppId, toastActivatorClsid: toastActivatorCLSID,
    });
  } catch {
    return false;
  }
}
