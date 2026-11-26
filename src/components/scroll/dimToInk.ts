/**
 * xterm draws "dim" text (SGR 2) at half opacity, which on parchment is too
 * faint to read and skips the minimum-contrast fix. Rewrite dim into an
 * explicit faded-ink foreground (ANSI bright black) instead, restoring the
 * real foreground when dim ends.
 *
 * Stateful per output stream: create one per terminal connection.
 */
export function createDimToInk(): (chunk: string) => string {
    const fadedInk = '90';
    let dim = false;
    // The foreground the program last asked for, as SGR params ('' = default).
    let foreground = '';
    // An escape sequence cut off at the end of the previous chunk.
    let carry = '';

    function rewrite(params: string): string {
        const tokens = params === '' ? ['0'] : params.split(';');
        const out: string[] = [];
        for (let index = 0; index < tokens.length; index += 1) {
            const token = tokens[index]!;
            const code = Number(token.split(':')[0]);
            // 38;5;n and 38;2;r;g;b take extra params (the colon form is one token).
            if ((code === 38 || code === 48) && !token.includes(':')) {
                const mode = tokens[index + 1];
                const length = mode === '5' ? 3 : mode === '2' ? 5 : 1;
                const color = tokens.slice(index, index + length).join(';');
                index += length - 1;
                if (code === 38) {
                    foreground = color;
                    if (dim) {
                        continue;
                    }
                }
                out.push(color);
                continue;
            }
            if (code === 0) {
                dim = false;
                foreground = '';
                out.push(token);
            } else if (code === 2) {
                dim = true;
                out.push(fadedInk);
            } else if (code === 22) {
                // Ends both bold and dim; put the real foreground back.
                out.push(token);
                if (dim) {
                    dim = false;
                    out.push(foreground || '39');
                }
            } else if ((code >= 30 && code <= 37) || (code >= 90 && code <= 97) || code === 39) {
                foreground = code === 39 ? '' : token;
                if (!dim) {
                    out.push(token);
                }
            } else {
                out.push(token);
            }
        }
        return out.length ? out.join(';') : '0';
    }

    return (chunk: string) => {
        let input = carry + chunk;
        carry = '';
        // Hold back an unfinished CSI at the very end until the next chunk.
        const tail = /\x1b(\[[0-9;:?]*)?$/.exec(input);
        if (tail) {
            carry = tail[0];
            input = input.slice(0, tail.index);
        }
        return input.replace(/\x1b\[([0-9;:]*)m/g, (_match, params: string) => `\x1b[${rewrite(params)}m`);
    };
}
