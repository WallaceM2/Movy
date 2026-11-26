import { access, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const expectedPackages = [
  ['apps/mobile', '@movy/mobile'],
  ['apps/admin', '@movy/admin'],
  ['apps/website', '@movy/website'],
  ['services/api', '@movy/api'],
  ['packages/shared', '@movy/shared'],
  ['packages/validation', '@movy/validation'],
  ['packages/api-client', '@movy/api-client'],
  ['packages/design-system', '@movy/design-system'],
  ['packages/config', '@movy/config'],
  ['packages/financial-core', '@movy/financial-core'],
];

const requiredPaths = [
  'infrastructure',
  'docs',
  'pnpm-workspace.yaml',
  'turbo.json',
  'package.json',
  'README.md',
  'infrastructure/compose.yaml',
  'docs/architecture.md',
  'docs/data-model.md',
  'docs/security.md',
  'docs/development-environment.md',
  'docs/PROJECT_STATUS.md',
  'docs/ROADMAP.md',
  'docs/DECISIONS.md',
  '.github/workflows/ci.yml',
];
const failures = [];

for (const relativePath of requiredPaths) {
  try {
    await access(join(root, relativePath));
  } catch {
    failures.push('Caminho ausente: ' + relativePath);
  }
}

for (const [directory, expectedName] of expectedPackages) {
  try {
    const manifestPath = join(root, directory, 'package.json');
    const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
    if (manifest.name !== expectedName) {
      failures.push(directory + ': esperado nome ' + expectedName + ', encontrado ' + manifest.name);
    }
    if (manifest.private !== true) {
      failures.push(directory + ': pacote deve permanecer private=true');
    }
  } catch (error) {
    failures.push(directory + ': manifesto ausente ou inválido (' + error.message + ')');
  }
}

if (failures.length > 0) {
  console.error('Verificação da estrutura MOVY falhou:');
  for (const failure of failures) console.error('- ' + failure);
  process.exitCode = 1;
} else {
  console.log('Estrutura MOVY válida: ' + expectedPackages.length + ' workspaces e caminhos-base presentes.');
}
