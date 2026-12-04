// Copies the agent office's drawing and routine code from the mod into modules/office/web/office/engine as plain browser modules.
// Run it again when the mod changes:
//   ELECTRON_RUN_AS_NODE=1 "/Applications/Visual Studio Code.app/Contents/MacOS/Code" tools/port-office.js

const fs = require('fs');
const path = require('path');
const ts = require('/Applications/Visual Studio Code.app/Contents/Resources/app/extensions/node_modules/typescript/lib/typescript.js');

const MOD = path.join(process.env.HOME, '.claude/mods/agent-office');
const OUT = path.join(__dirname, '..', 'modules', 'office', 'web', 'office', 'engine');
const FILES = ['office', 'draw'].flatMap((dir) => fs.readdirSync(path.join(MOD, 'hooks', dir))
  .filter((name) => name.endsWith('.ts')).map((name) => `${dir}/${name}`)).concat('site/sessions.ts');

for (const file of FILES) {
  const source = fs.readFileSync(path.join(MOD, 'hooks', file), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, verbatimModuleSyntax: false },
  });
  const browser = outputText.replace(/from '(\.\.?\/[^']+)'/g, "from '$1.js'");
  const target = path.join(OUT, file.replace(/\.ts$/, '.js'));
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, browser);
}

// The mod's page, as is, except that its drawing files come from host.js instead of a server.
const version = /export const VERSION = (\d+)/.exec(fs.readFileSync(path.join(MOD, 'hooks', 'site', 'server.ts'), 'utf8'))[1];
fs.writeFileSync(path.join(OUT, 'version.js'), `export const VERSION = ${version};\n`);
for (const name of ['office.js', 'office.css']) fs.copyFileSync(path.join(MOD, 'web', name), path.join(OUT, '..', `mod-${name}`));
const page = fs.readFileSync(path.join(MOD, 'web', 'index.html'), 'utf8')
  .replace('<link rel="stylesheet" href="office.css?v=__VERSION__">', '<link rel="stylesheet" href="mod-office.css">\n  <link rel="stylesheet" href="host.css">')
  .replace(' src="scene.svg?v=__VERSION__"', '')
  .replace(' src="rooms.svg?v=__VERSION__"', '')
  .replace('<script src="office.js?v=__VERSION__"></script>', '<script type="module" src="host.js"></script>');
fs.writeFileSync(path.join(OUT, '..', 'index.html'), page);
console.log(`Ported ${FILES.length} files to ${OUT}`);
