import { FROSTWOOD_PACK } from './frostwood.pack';
import type { WorldPack, WorldRegistryEntry } from './types';

export const WORLD_REGISTRY: WorldRegistryEntry[] = [
  {
    id: FROSTWOOD_PACK.id,
    name: FROSTWOOD_PACK.name,
    subtitle: FROSTWOOD_PACK.subtitle,
    unlocked: true,
    pack: FROSTWOOD_PACK,
  },
  {
    id: 'ember_canopy',
    name: 'Ember Canopy',
    subtitle: 'Coming Soon — Sunlit treetop clans & wildfire winds',
    unlocked: false,
    comingSoonText: 'Coming Soon — Sunlit treetop clans & wildfire winds',
  },
];

export function getWorldPackById(worldId: string): WorldPack {
  const match = WORLD_REGISTRY.find((entry) => entry.id === worldId && entry.unlocked && entry.pack);
  return match?.pack ?? FROSTWOOD_PACK;
}
