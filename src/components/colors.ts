const PALETTE = ["#1772F6", "#F2711C", "#16A37F", "#8B5CF6"];
export const stanceColor = (i: number) => PALETTE[((i % PALETTE.length) + PALETTE.length) % PALETTE.length];
