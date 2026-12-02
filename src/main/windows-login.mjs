export const loginStartArgument = '--amatta-login-start';

export function createWindowsLoginStart(app, executable) {
  const name = 'Amatta';
  const appPath = app.isPackaged ? null : app.getAppPath();
  const args = appPath ? [appPath, loginStartArgument] : [loginStartArgument];
  const options = { path: executable, args };

  function currentItem() {
    // Electron filters launchItems by executable. Other entries for the same
    // Electron runtime, and machine-wide startup entries, have separate owners.
    return app.getLoginItemSettings(options).launchItems.find(item =>
      item.scope === 'user' && item.name === name && (!appPath || item.args.includes(appPath)));
  }

  return {
    read: () => currentItem()?.enabled === true,
    write(enabled) {
      if (typeof enabled !== 'boolean') throw new Error('자동 시작 설정이 올바르지 않습니다.');
      if (!enabled && !currentItem()) return false;
      app.setLoginItemSettings({ ...options, name, openAtLogin: enabled, enabled });
      const item = currentItem();
      if (enabled ? item?.enabled !== true : item !== undefined) {
        throw new Error('Windows 로그인 시 자동 시작 설정을 변경하지 못했습니다.');
      }
      return enabled;
    },
  };
}
