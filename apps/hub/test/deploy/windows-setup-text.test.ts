/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// 10 v0.22 §13.4 BR-27 / BR-31: what can be checked of PosHubSetup.iss off Windows (its text; the behaviour runs in
// .github/workflows/windows-installer.yml, BR-33).

const ISS = readFileSync(fileURLToPath(new URL('../../deploy/windows/PosHubSetup.iss', import.meta.url)), 'utf8');

function body(name: string): string {
  const start = ISS.indexOf(`\nprocedure ${name};`);
  expect(start, name).toBeGreaterThan(0);
  const end = ISS.indexOf('\nend;\n', start);
  return ISS.slice(start, end);
}

/** the text outside `#ifdef AllowTest … (#else | #endif)` */
function shipped(text: string): string {
  return text.replace(/#ifdef AllowTest\n[\s\S]*?(?=#else\n|#endif\n)/g, '');
}

describe('[10 BR-27, BR-31] PosHubSetup.iss', () => {
  it('BR-27: upgrade mode runs the A8 permissions step before it starts the launcher', () => {
    const up = body('DoUpgrade');
    const acl = up.indexOf("RunMust('Folder permissions (A8)', 5)");
    expect(acl).toBeGreaterThan(0);
    expect(acl).toBeLessThan(up.indexOf('launcher.mjs" upgrade'));
  });

  it('BR-31: /ANSWERS and /ASKEXTERNAL are read only in a /DAllowTest=1 build', () => {
    expect(ISS).toContain('{param:ANSWERS|}');
    expect(shipped(ISS)).not.toContain('{param:ANSWERS');
    expect(shipped(ISS)).not.toContain('{param:ASKEXTERNAL');
  });

  it('BR-31: Setup notices the launcher process ending and shows the last line of its log', () => {
    const up = body('DoUpgrade');
    expect(up).toContain("echo !errorlevel!>\"' + ExitFile");
    expect(up).toContain("'/V:ON /S /C");
    expect(up).toMatch(/LoadStringFromFile\(ExitFile, S\)/);
    expect(up).toContain('LastLogLine(UpLog)');
  });
});
