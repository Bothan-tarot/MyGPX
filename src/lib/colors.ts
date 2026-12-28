/** Couleurs proposées pour les traces (attribuées à tour de rôle). */
export const PALETTE = ['#e11d48', '#2563eb', '#16a34a', '#d97706', '#7c3aed', '#0891b2', '#db2777', '#65a30d'];

export const paletteColor = (i: number): string => PALETTE[i % PALETTE.length];
