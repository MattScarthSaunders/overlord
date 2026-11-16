const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vscode = require('vscode');

const requestPath = path.join(os.homedir(), '.agent-controller', 'focus-request.json');
let focusInFlight = Promise.resolve();

function activate(context) {
    const dir = path.dirname(requestPath);
    fs.mkdirSync(dir, { recursive: true });
    if (!fs.existsSync(requestPath)) {
        fs.writeFileSync(requestPath, '{}\n');
    }
    const watcher = fs.watch(requestPath, () => {
        queueFocus();
    });
    context.subscriptions.push({
        dispose() {
            watcher.close();
        },
    });
    context.subscriptions.push(
        vscode.commands.registerCommand('agentController.focusTerminal', () => {
            queueFocus();
        }),
    );
    queueFocus();
}

function queueFocus() {
    focusInFlight = focusInFlight.then(focusFromRequest, focusFromRequest);
}

async function focusFromRequest() {
    let request;
    try {
        request = JSON.parse(fs.readFileSync(requestPath, 'utf8'));
    } catch {
        return;
    }
    const shellPid = Number(request.shellPid);
    if (!shellPid) {
        return;
    }
    if (request.ts && Date.now() - Number(request.ts) > 15_000) {
        return;
    }
    const terminals = vscode.window.terminals;
    const processIds = await Promise.all(
        terminals.map((terminal) => terminal.processId),
    );
    for (let index = 0; index < terminals.length; index += 1) {
        if (processIds[index] === shellPid) {
            terminals[index].show(true);
            return;
        }
    }
}

function deactivate() {}

module.exports = {
    activate,
    deactivate,
};
