import assert from 'node:assert/strict';
import test from 'node:test';
import { createWindowsLoginStart, loginStartArgument } from '../src/main/windows-login.mjs';

for (const isPackaged of [true, false]) {
  test(`${isPackaged ? '설치본' : '개발본'} 자동 시작은 현재 사용자 항목과 Windows 활성 상태를 확인한다`, () => {
    const appPath = 'C:\\개발 폴더\\Amatta';
    const executable = isPackaged ? 'C:\\Program Files\\Amatta\\Amatta.exe' : appPath + '\\node_modules\\electron\\dist\\electron.exe';
    const args = isPackaged ? [loginStartArgument] : [appPath, loginStartArgument];
    const other = { scope: 'user', name: 'Another app', args: [], enabled: true };
    const machine = { scope: 'machine', name: 'Amatta', args: [], enabled: true };
    const items = [other, machine];
    const writes = [];
    const settings = createWindowsLoginStart({
      isPackaged,
      getAppPath: () => appPath,
      getLoginItemSettings(options) {
        assert.deepEqual(options, { path: executable, args });
        return { launchItems: items };
      },
      setLoginItemSettings(options) {
        writes.push(options);
        if (options.openAtLogin) {
          items.push({ scope: 'user', name: options.name, args: isPackaged ? [] : [appPath], enabled: true });
        } else {
          items.pop();
        }
      },
    }, executable);
    assert.equal(settings.read(), false);
    assert.equal(settings.write(false), false);
    assert.throws(() => settings.write('true'));
    assert.equal(writes.length, 0);
    assert.equal(settings.write(true), true);
    assert.deepEqual(writes[0], { path: executable, args, name: 'Amatta', openAtLogin: true, enabled: true });
    assert.equal(settings.read(), true);
    items.at(-1).enabled = false;
    assert.equal(settings.read(), false);
    assert.equal(settings.write(false), false);
    assert.deepEqual(items, [other, machine]);
  });
}

test('Windows가 자동 시작 등록을 반영하지 않으면 설정 오류를 표시한다', () => {
  const settings = createWindowsLoginStart({
    isPackaged: true,
    getLoginItemSettings: () => ({ launchItems: [] }),
    setLoginItemSettings() {},
  }, 'C:\\Apps\\Amatta.exe');
  assert.throws(() => settings.write(true), /변경하지 못했습니다/);
});
