/** .mjs と .js は、どの環境でも動くよう、今のNode.jsで動かす。 */
export const launch = (bin: string, args: string[]): [string, string[]] => (/\.[cm]?js$/.test(bin) ? [process.execPath, [bin, ...args]] : [bin, args])
