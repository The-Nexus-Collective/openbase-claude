export class CliError extends Error {
    exitCode;
    constructor(message, exitCode = 1) {
        super(message);
        this.exitCode = exitCode;
        this.name = 'CliError';
    }
}
const useColor = process.stdout.isTTY && !process.env.NO_COLOR;
const paint = (code) => (s) => (useColor ? `\x1b[${code}m${s}\x1b[0m` : s);
export const c = {
    bold: paint(1),
    dim: paint(2),
    red: paint(31),
    green: paint(32),
    yellow: paint(33),
    cyan: paint(36),
};
export function statusColor(status) {
    if (status === 'ready' || status === 'passed' || status === 'pass')
        return c.green(status);
    if (status === 'failed' || status === 'error' || status === 'fail')
        return c.red(status);
    if (status === 'warn')
        return c.yellow(status);
    return c.yellow(status);
}
export function printJson(value) {
    process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}
export function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}
