import { describe, it, expect } from 'vitest';
import { buildProfileLocations } from '../../src/powershell/profiles';

describe('PowerShell profile inventory', () => {
  it('shares current-user rows and separates installation-specific all-users rows', () => {
    const rows = buildProfileLocations('linux', [{
      edition: 'PowerShell 7', userDirectory: '/home/me/.config/powershell',
      installations: [
        { id: 'one', executable: '/one/pwsh', home: '/one' },
        { id: 'two', executable: '/two/pwsh', home: '/two', channel: 'Preview' },
      ],
    }]);
    expect(rows.filter(r => r.scope === 'Current User')).toHaveLength(3);
    expect(rows.filter(r => r.scope === 'All Users')).toHaveLength(6);
    expect(rows.map(r => r.path)).toContain('/two/Microsoft.VSCode_profile.ps1');
    expect(new Set(rows.filter(r => r.scope === 'All Users').map(r => r.installation))).toEqual(new Set(['one','two']));
    expect(rows.some(r => r.host === 'ISE')).toBe(false);
  });

  it('builds shared Windows PowerShell user rows and ISE rows for each system installation', () => {
    const rows = buildProfileLocations('win32', [{
      edition: 'Windows PowerShell', userDirectory: 'D:\\Documents\\WindowsPowerShell',
      installations: [
        {id:'system32', executable:'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', home:'C:\\Windows\\System32\\WindowsPowerShell\\v1.0'},
        {id:'syswow64', executable:'C:\\Windows\\SysWOW64\\WindowsPowerShell\\v1.0\\powershell.exe', home:'C:\\Windows\\SysWOW64\\WindowsPowerShell\\v1.0'},
      ],
    }]);
    expect(rows).toHaveLength(12);
    expect(rows.filter(row => row.scope === 'Current User')).toHaveLength(4);
    expect(rows.filter(row => row.scope === 'All Users' && row.host === 'ISE')).toHaveLength(2);
    expect(rows.map(row => row.path)).toContain('D:\\Documents\\WindowsPowerShell\\Microsoft.PowerShellISE_profile.ps1');
    expect(rows.map(row => row.path)).toContain('C:\\Windows\\SysWOW64\\WindowsPowerShell\\v1.0\\Microsoft.PowerShellISE_profile.ps1');
  });
});
