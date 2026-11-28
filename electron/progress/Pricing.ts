/**
 * What tokens cost at list API prices, which is how XP puts every provider
 * and model on one scale: a cached token re-read costs a fraction of a fresh
 * one, output costs several times input, and Opus costs more than Haiku.
 * Whether the user pays per token or by subscription doesn't matter here:
 * this is only a fair measure of work.
 *
 * $ per million tokens. Anthropic's from its price list (Nov 2026). Cache
 * writes are 1.25x input (5-minute cache) or 2x (1-hour); cache reads, where a
 * model's price isn't listed, 0.1x input.
 */

export type Rates = { input: number; output: number; cacheRead: number };

export type TokenCounts = {
    input: number;
    output: number;
    /** Written to a 5-minute cache (or unspecified). */
    cacheWrite5m: number;
    cacheWrite1h: number;
    cacheRead: number;
};

export const noTokens = (): TokenCounts => ({ input: 0, output: 0, cacheWrite5m: 0, cacheWrite1h: 0, cacheRead: 0 });

const rates = (input: number, output: number, cacheRead = input / 10): Rates => ({ input, output, cacheRead });

/** Anthropic models, most specific first (matched against the start of the id). */
const claudeRates: Array<[prefix: string, rates: Rates]> = [
    ['claude-fable-5-2', rates(8, 40, 0.2)],
    ['claude-mythos-5-2', rates(8, 40, 0.2)],
    ['claude-fable-5', rates(10, 50)],
    ['claude-mythos', rates(10, 50)],
    ['claude-opus-5-5', rates(4, 20, 0.2)],
    ['claude-opus-5', rates(5, 25)],
    ['claude-opus-4-5', rates(5, 25)],
    ['claude-opus-4-6', rates(5, 25)],
    ['claude-opus-4-7', rates(5, 25)],
    ['claude-opus-4-8', rates(5, 25)],
    ['claude-opus', rates(15, 75)],
    ['claude-sonnet-5-5', rates(2, 10, 0.1)],
    ['claude-sonnet-5', rates(2, 10)],
    ['claude-sonnet', rates(3, 15)],
    ['claude-haiku-5-5', rates(0.1, 0.5, 0.01)],
    ['claude-haiku-4-5', rates(1, 5)],
    ['claude-haiku', rates(0.8, 4)],
    ['claude-3-5-haiku', rates(0.8, 4)],
    ['claude-3', rates(3, 15)],
];

/** For a model this table doesn't know: about mid-range. */
export const fallbackRates = rates(3, 15);

/** Rates for an Anthropic model id, or null when it isn't one we know. */
export function claudeModelRates(model: string): Rates | null {
    const id = model.toLowerCase();
    return claudeRates.find(([prefix]) => id.startsWith(prefix))?.[1] ?? null;
}

/**
 * Models used through Cursor, by name as Cursor reports it ("claude-4.5-sonnet-
 * thinking", "gpt-5", "auto"…). Only used when Cursor doesn't give a cost
 * itself. Non-Anthropic prices here are approximate.
 */
export function cursorModelRates(model: string): Rates {
    const name = model.toLowerCase();
    if (name.includes('opus')) {
        return /4[.-]?[5-8]|5/.test(name) ? rates(5, 25) : rates(15, 75);
    }
    if (name.includes('sonnet')) {
        return rates(3, 15);
    }
    if (name.includes('haiku')) {
        return rates(1, 5);
    }
    if (name.includes('gpt-5') || name.includes('gpt5')) {
        return name.includes('mini') ? rates(0.25, 2, 0.025) : rates(1.25, 10, 0.125);
    }
    if (name.includes('gemini')) {
        return name.includes('flash') ? rates(0.3, 2.5, 0.03) : rates(1.25, 10, 0.125);
    }
    // Cursor's own (Auto, Composer…) at Cursor's Auto rates.
    return rates(1.25, 6, 0.25);
}

/** The tokens' cost in dollars. `multiplier`: e.g. 2 for fast mode. */
export function tokenCost(tokens: TokenCounts, rate: Rates, multiplier = 1): number {
    const perToken = (dollarsPerMillion: number) => dollarsPerMillion / 1_000_000;
    return multiplier * (
        tokens.input * perToken(rate.input)
        + tokens.output * perToken(rate.output)
        + tokens.cacheWrite5m * perToken(rate.input * 1.25)
        + tokens.cacheWrite1h * perToken(rate.input * 2)
        + tokens.cacheRead * perToken(rate.cacheRead)
    );
}

/** XP for a cost: 1 XP per tenth of a cent. */
export function xpFor(dollars: number): number {
    return dollars * 1_000;
}
