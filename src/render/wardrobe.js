import { hashLook } from './look.js';
import { PALETTE } from './palette.js';
import { ERA_ART_PREVIEW, ERAS_OFF, eraArtEra } from './era-art.js';
import { packOn } from './packs.js';

export const WARDROBE_MODELS = ['era_attire'];
export const TEE_PRINTS = ['parcel_paws', 'onlineland', 'y2k', 'shoutbook', 'tuesday', 'beta_forever', 'weekend', 'ship_it'];

const TEES = {
  parcel_paws: { shirt: 'fabric_teal', trim: 'wall_cream', neckline: 'ringer' },
  onlineland: { shirt: 'wall_cream', trim: 'fabric_slate', neckline: 'raglan', longSleeve: true },
  y2k: { shirt: 'fabric_mustard', trim: 'ink', neckline: 'ringer' },
  shoutbook: { shirt: 'metal_soft', trim: 'metal_soft' },
  tuesday: { shirt: 'fabric_terracotta', trim: 'wall_cream', neckline: 'ringer' },
  beta_forever: { shirt: 'fabric_teal', trim: 'fabric_teal', allOver: true, longSleeve: true },
  weekend: { shirt: 'plastic_charcoal', trim: 'plastic_charcoal' },
  ship_it: { shirt: 'paper', trim: 'fabric_teal', neckline: 'raglan' },
};

// The wardrobe everyone wears: an early era's, or 'throwback' (the Throwback pack, #547) where
// the era has none of its own, which dresses one person in four in a period look.
export function wardrobeEra(state) {
  if (ERAS_OFF) return null;
  const era = ERA_ART_PREVIEW ? eraArtEra(state) : state?.founding?.startEra ? state.era?.id : null;
  if (['preinternet', 'dotcom', 'dotcom-bust', 'web2'].includes(era)) return era;
  return packOn(state, 'throwback') ? 'throwback' : null;
}

const THROWBACK_ERAS = ['preinternet', 'dotcom', 'web2'];

// Clothes follow the career; each person's cut and print stay stable within that wardrobe.
export function wardrobeLook(appearance, era) {
  if (!era) return null;
  const h = hashLook(appearance);
  if (era === 'throwback') {
    // Fixed per person: one in four, in an early era's look, a parody tee or a polo in the web years.
    if (h % 4 !== 1) return null;
    const pick = THROWBACK_ERAS[(h >>> 3) % THROWBACK_ERAS.length];
    return wardrobeLook({ ...appearance, wardrobeVariant: appearance.wardrobeVariant ?? ((h >>> 7) % 2 ? 3 : 2) }, pick);
  }
  const variant = appearance.wardrobeVariant ?? h % 4;
  if (era === 'preinternet') return {
    era, cut: 'shirt', leg: 'khaki', glasses: true,
    shirt: PALETTE[['paper', 'wall_sage', 'wall_cream', 'metal_soft'][h % 4]], pants: PALETTE.wall_trim,
  };
  const web = era === 'web2';
  const cut = variant === 3 ? 'tee' : web ? 'hoodie' : variant === 2 ? 'polo' : 'fleece';
  const prints = web ? TEE_PRINTS.slice(3) : TEE_PRINTS.slice(0, 3);
  const print = appearance.eraPrint ?? prints[(h >>> 5) % prints.length];
  const tee = cut === 'tee' ? TEES[print] : null;
  return {
    era, cut, leg: web ? 'jeans' : 'cargo', glasses: false,
    shirt: PALETTE[tee?.shirt ?? ['fabric_sage', 'fabric_slate', 'wall_cream', 'fabric_teal'][h % 4]],
    pants: PALETTE[web ? 'plastic_charcoal' : 'wall_trim'],
    print, tee,
  };
}
