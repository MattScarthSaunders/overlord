import type { AgentProvider } from '../../../electron/adapters/types.js';

/** A banner's cloth: its colours, trim and weave. */
export type BannerCloth = {
    cloth: string;
    clothLight: string;
    clothFold: string;
    trim: string;
    trimLight: string;
    /** 'folds' (soft hanging folds), 'twill' (diagonal lines) or 'grid' (fine squares). */
    weave: 'folds' | 'twill' | 'grid';
};

/** The red cloth of the scrolls' title banners. */
export const redCloth: BannerCloth = {
    cloth: '#8c2a1a',
    clothLight: '#a8402a',
    clothFold: '#6e1f13',
    trim: '#d9a441',
    trimLight: '#f2cf6b',
    weave: 'folds',
};

/** Claude's: ember orange like its orb, a diagonal twill, gold trim. */
export const claudeCloth: BannerCloth = {
    cloth: '#b4502a',
    clothLight: '#d0703f',
    clothFold: '#8a3517',
    trim: '#d9a441',
    trimLight: '#f2cf6b',
    weave: 'twill',
};

/** Cursor's: arcane blue like its orb, a fine grid weave, silver trim. */
export const cursorCloth: BannerCloth = {
    cloth: '#24479a',
    clothLight: '#3f66bf',
    clothFold: '#183273',
    trim: '#aeb9c8',
    trimLight: '#e3ebf5',
    weave: 'grid',
};

/** Codex's: the deep periwinkle of its cloud, a fine grid weave, silver trim. */
export const codexCloth: BannerCloth = {
    cloth: '#3b45b8',
    clothLight: '#5a63d6',
    clothFold: '#2a3189',
    trim: '#aeb9c8',
    trimLight: '#e3ebf5',
    weave: 'grid',
};

/** Antigravity's: Google blue, soft folds, gold trim. */
export const antigravityCloth: BannerCloth = {
    cloth: '#2f63c9',
    clothLight: '#4b80e3',
    clothFold: '#214a9c',
    trim: '#d9a441',
    trimLight: '#f2cf6b',
    weave: 'folds',
};

/** Each provider's cloth, for whatever flies its colours. */
export const providerCloth: Record<AgentProvider, BannerCloth> = {
    claude: claudeCloth,
    cursor: cursorCloth,
    codex: codexCloth,
    antigravity: antigravityCloth,
};
