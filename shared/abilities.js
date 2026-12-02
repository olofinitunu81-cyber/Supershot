// Abilities: every loadout carries three, fired with their own keys (Q / E / X by default,
// on-screen buttons on phones). Movement abilities run in the shared simulation so they
// are predicted instantly on the client; the others are resolved by the server.

export const ABILITIES = {
  surge: { id: 'surge', index: 0, name: 'SURGE', short: 'SRG', cd: 4.5, color: '#19e6ff', desc: 'Blast forward in the direction you are moving. Works in the air.' },
  skyhop: { id: 'skyhop', index: 1, name: 'SKYHOP', short: 'HOP', cd: 6, color: '#9b5bff', desc: 'Launch straight up for a huge jump, even mid-air.' },
  frag: { id: 'frag', index: 2, name: 'FRAG', short: 'FRG', cd: 9, color: '#ff7a2a', desc: 'Throw a grenade that explodes on impact.' },
  patch: { id: 'patch', index: 3, name: 'PATCH', short: 'HP+', cd: 13, color: '#3dff9a', desc: 'Heal 60 health over 2 seconds.' },
  overdrive: { id: 'overdrive', index: 4, name: 'OVERDRIVE', short: 'OVR', cd: 16, color: '#ffd400', desc: '25% faster movement and 50% faster reloads for 5 seconds.' },
  pulse: { id: 'pulse', index: 5, name: 'PULSE', short: 'PLS', cd: 18, color: '#ff2fa6', desc: 'See every enemy through walls for 4 seconds.' },
};

export const ABILITY_LIST = Object.values(ABILITIES).sort((a, b) => a.index - b.index);
export const DEFAULT_ABILITIES = ['surge', 'skyhop', 'frag'];

export const SURGE_SPEED = 17;
export const SURGE_TIME = 0.2;
export const SKYHOP_VEL = 11.5;
export const OVERDRIVE_TIME = 5;
export const PULSE_TIME = 4;
export const PATCH = { amount: 60, time: 2 };

/** Three distinct valid ability ids (fills gaps with defaults). */
export function sanitizeAbilities(list) {
  const out = [];
  if (Array.isArray(list)) for (const id of list) if (ABILITIES[id] && !out.includes(id) && out.length < 3) out.push(id);
  for (const id of DEFAULT_ABILITIES) if (out.length < 3 && !out.includes(id)) out.push(id);
  for (const a of ABILITY_LIST) if (out.length < 3 && !out.includes(a.id)) out.push(a.id);
  return out;
}

// The thrown grenade behaves like a weapon projectile (kill feed, damage, explosions).
export const FRAG_INDEX = 250;
export const FRAG_DEF = {
  id: 'frag', index: FRAG_INDEX, name: 'FRAG', short: 'FRAG', kind: 'ability', cls: 'ABILITY',
  projectile: { speed: 21, gravity: 17, radius: 0.16, life: 2.4, explode: { radius: 5.2, damage: 92, minDamage: 20, selfMul: 0.4 } },
};
