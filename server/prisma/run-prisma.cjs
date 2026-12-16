const path = require('path');
const { execFileSync } = require('child_process');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(__dirname, '..', '.env') });
dotenv.config({ path: path.resolve(__dirname, '..', '..', '.env') });

const args = process.argv.slice(2);
const serverDir = path.resolve(__dirname, '..');
const prismaBin = path.resolve(serverDir, 'node_modules', '.bin', process.platform === 'win32' ? 'prisma.cmd' : 'prisma');

execFileSync(prismaBin, args, {
  cwd: serverDir,
  stdio: 'inherit',
  env: process.env,
  shell: process.platform === 'win32'
});
