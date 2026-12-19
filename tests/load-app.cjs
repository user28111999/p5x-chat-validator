const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const scripts = [...html.matchAll(/<script\s+src="([^"]+)"[^>]*><\/script>/g)]
.map(match => match[1])
.filter(source => source !== 'config.js');

function loadApp(sandbox) {
  vm.createContext(sandbox);
  for (const script of scripts) {
    vm.runInContext(fs.readFileSync(path.join(root, script), 'utf8'), sandbox, {
    filename: script,
    });
  }
}

module.exports = { html, scripts, loadApp };
