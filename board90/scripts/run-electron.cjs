// Launch Electron with a clean env (VS Code terminals set ELECTRON_RUN_AS_NODE, which breaks the app).
const { spawn } = require('node:child_process');
const electron = require('electron');
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(electron, ['.'], { stdio: 'inherit', env, cwd: require('node:path').join(__dirname, '..') });
child.on('exit', (code) => process.exit(code ?? 0));
