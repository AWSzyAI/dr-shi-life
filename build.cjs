'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function stripHeader(src) {
  return src.replace(/^\uFEFF/, '').replace(/^\s*['"]use strict['"];?\s*/, '');
}

function wrapModule(varName, filePath) {
  const code = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
  return `const ${varName} = (() => { const module = {exports:{}};\n${code}\nreturn module.exports; })();\n`;
}

function readUiBundle(dir = __dirname) {
  const mapCanvas = wrapModule('__mapCanvas', path.join(dir, 'map-canvas.js'));
  const parts = ['ui-modals.js', 'ui-todo.js', 'ui-knowledge.js', 'ui-kgraph.js', 'ui-feeds.js', 'ui.js']
    .map(file => stripHeader(fs.readFileSync(path.join(dir, file), 'utf8')));
  return `'use strict';\n${mapCanvas}${parts.join('\n')}`;
}

function buildBundle(dir = __dirname) {
  const modules = [
    ['__safety', 'safety.js'],
    ['__lifeData', 'data.js'],
    ['__todoData', 'todos.js'],
    ['__resourceData', 'resources.js'],
    ['__ideaData', 'ideas.js'],
    ['__kgraphData', 'knowledge-graph.js'],
    ['__mindmap', 'mindmap.js'],
    ['__journalData', 'journal.js'],
    ['__collectionData', 'collection.js'],
    ['__imageData', 'images.js'],
    ['__imageOrganizer', 'image-mover.js']
  ].map(([name, file]) => wrapModule(name, path.join(dir, file))).join('');
  const ui = stripHeader(readUiBundle(dir));
  const output = `'use strict';\n${modules}${ui}`;
  new vm.Script(output, { filename: 'main.js' });
  return output;
}

function parseDeployDir(argv = process.argv.slice(2), env = process.env) {
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--deploy') {
      const next = argv[i + 1];
      if (next && !next.startsWith('--')) return next;
      if (env.DRSHI_PLUGIN_DIR) return env.DRSHI_PLUGIN_DIR;
      throw new Error('Missing target directory for --deploy (pass a path or set DRSHI_PLUGIN_DIR).');
    }
    if (arg.startsWith('--deploy=')) {
      const val = arg.slice('--deploy='.length);
      if (val) return val;
      throw new Error('Missing target directory for --deploy=');
    }
  }
  return null;
}

function deployBundle(output, targetDir, srcDir = __dirname) {
  const resolvedSrc = path.resolve(srcDir);
  const resolvedTarget = path.resolve(targetDir);
  fs.mkdirSync(resolvedTarget, { recursive: true });
  fs.writeFileSync(path.join(resolvedTarget, 'main.js'), output);
  if (resolvedTarget !== resolvedSrc) {
    for (const file of ['styles.css', 'manifest.json']) {
      fs.copyFileSync(path.join(resolvedSrc, file), path.join(resolvedTarget, file));
    }
  }
  return resolvedTarget;
}

if (require.main === module) {
  const output = buildBundle(__dirname);
  const apply = process.argv.includes('--apply');
  const deployDir = parseDeployDir();
  if (apply) {
    fs.writeFileSync(path.join(__dirname, 'main.js'), output);
    console.log('Built main.js: ' + Buffer.byteLength(output) + ' bytes');
  }
  if (deployDir) {
    const dest = deployBundle(output, deployDir, __dirname);
    console.log('Deployed main.js, styles.css, manifest.json to: ' + dest);
  }
  if (!apply && !deployDir) {
    console.log('Preview: valid bundle, ' + Buffer.byteLength(output) + ' bytes. Use --apply to write main.js or --deploy <dir> to deploy.');
  }
}

module.exports = { readUiBundle, buildBundle, parseDeployDir, deployBundle };
