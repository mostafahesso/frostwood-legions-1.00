import { useEffect, useState } from 'react';
import {
  getAssetDataUrl,
  getAssetRevision,
  subscribeAssetChanges,
} from '../renderer/spriteLoader';

export function useResolvedAssetUrl(
  assetId: string,
  worldId: string = 'frostwood'
): string | null {
  const [, setRev] = useState(() => getAssetRevision());
  useEffect(() => subscribeAssetChanges(() => setRev(getAssetRevision())), []);
  return getAssetDataUrl(worldId, assetId);
}

export function SunFruitIcon({
  className = 'w-5 h-5',
  worldId = 'frostwood',
}: {
  className?: string;
  worldId?: string;
}) {
  const customUrl = useResolvedAssetUrl('ui/icon_sunfruit.webp', worldId);
  if (customUrl) {
    return (
      <img
        src={customUrl}
        alt=""
        aria-hidden="true"
        className={`${className} object-contain`}
      />
    );
  }
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <circle cx="12" cy="13" r="7.5" fill="#FFB830" stroke="#0F172A" strokeWidth="1.8" />
      <circle cx="9.6" cy="10.8" r="2.2" fill="#FEF3C7" />
      <path
        d="M12 5.5C12 3.8 13.8 2.5 16 2.8C15.5 4.8 14 5.8 12 5.5Z"
        fill="#6EE7B7"
        stroke="#0F172A"
        strokeWidth="1.2"
      />
    </svg>
  );
}

export function GlimmerIcon({
  className = 'w-5 h-5',
  worldId = 'frostwood',
}: {
  className?: string;
  worldId?: string;
}) {
  const customUrl = useResolvedAssetUrl('ui/icon_glimmer.webp', worldId);
  if (customUrl) {
    return (
      <img
        src={customUrl}
        alt=""
        aria-hidden="true"
        className={`${className} object-contain`}
      />
    );
  }
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <polygon
        points="12,2.5 18.5,11 12,21.5 5.5,11"
        fill="#7DD3FC"
        stroke="#0F172A"
        strokeWidth="1.8"
      />
      <polygon points="12,5 15.5,11 12,18 12,5" fill="#E0F2FE" opacity="0.7" />
    </svg>
  );
}

export function FrostwoodTitleEmblem() {
  return (
    <svg
      viewBox="0 0 360 118"
      className="w-full max-w-[340px] h-auto mx-auto drop-shadow-[0_6px_18px_rgba(0,0,0,0.6)]"
      role="img"
      aria-label="Frostwood"
    >
      <circle
        cx="180"
        cy="34"
        r="24"
        fill="rgba(255, 184, 48, 0.14)"
        stroke="#FFB830"
        strokeWidth="1.5"
      />
      <path
        d="M180 14 L192 32 L185 32 L195 46 L165 46 L175 32 L168 32 Z"
        fill="#2F456E"
        stroke="#7DD3FC"
        strokeWidth="1.4"
      />
      <circle cx="180" cy="30" r="5.5" fill="#FFB830" stroke="#0B1326" strokeWidth="1.4" />

      <text
        x="180"
        y="86"
        textAnchor="middle"
        fill="#F8FAFC"
        stroke="#0B1326"
        strokeWidth="5"
        paintOrder="stroke fill"
        fontFamily="Georgia, Cambria, serif"
        fontSize="38"
        fontWeight="700"
        letterSpacing="4"
      >
        FROSTWOOD
      </text>
      <text
        x="180"
        y="108"
        textAnchor="middle"
        fill="#CBD5E1"
        fontFamily="ui-sans-serif, system-ui, sans-serif"
        fontSize="11.5"
        fontWeight="600"
        letterSpacing="3.2"
      >
        SUN-FRUIT FRONTIER
      </text>
    </svg>
  );
}
