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
