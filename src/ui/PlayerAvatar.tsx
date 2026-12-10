export interface PlayerAvatarMeta {
  src: string;
  objectPosition: string;
  scale?: number;
  title: string;
}

const AVATAR_GALLERY: readonly PlayerAvatarMeta[] = [
  {
    src: '/art/avatars/avatar-player.avif',
    objectPosition: '50% 22%',
    scale: 1.12,
    title: '佛罗伦萨首席商主',
  },
  {
    src: '/art/avatars/avatar-medici.avif',
    objectPosition: '50% 22%',
    scale: 1.06,
    title: '美第奇商匠',
  },
  {
    src: '/art/avatars/avatar-venice.avif',
    objectPosition: '55% 19%',
    scale: 1.32,
    title: '威尼斯珠宝商',
  },
  {
    src: '/art/avatars/avatar-antwerp.avif',
    objectPosition: '50% 28%',
    scale: 1.14,
    title: '安特卫普行家',
  },
];

/** Resolves a distinct 15th-century Renaissance oil portrait for each of the up to 4 seats */
export function getPlayerAvatarMeta(
  playerIndex: number,
  playerName?: string,
): PlayerAvatarMeta {
  if (playerName) {
    if (playerName.includes('美第奇')) return AVATAR_GALLERY[1];
    if (playerName.includes('威尼斯')) return AVATAR_GALLERY[2];
    if (playerName.includes('安特卫普')) return AVATAR_GALLERY[3];
  }
  const safeIdx = Math.abs(playerIndex) % AVATAR_GALLERY.length;
  return AVATAR_GALLERY[safeIdx];
}

export function PlayerAvatar({
  playerIndex,
  name,
  active = false,
  size = 44,
}: {
  playerIndex: number;
  name: string;
  active?: boolean;
  size?: number;
}) {
  const meta = getPlayerAvatarMeta(playerIndex, name);

  return (
    <div
      style={{ width: size, height: size }}
      className="relative shrink-0 rounded-full select-none"
    >
      {/* Brushed antique-brass outer portrait medallion bezel */}
      <div
        className={`w-full h-full rounded-full p-[2px] transition-[box-shadow,transform] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] ${
          active
            ? 'bg-gradient-to-br from-[#fff2c6] via-[#d9b25a] to-[#7d5a1c] shadow-[0_0_16px_rgba(226,197,122,0.48),0_4px_12px_rgba(0,0,0,0.72)]'
            : 'bg-gradient-to-br from-[#c4a15b]/72 via-[#6c5328]/72 to-[#2e2212] shadow-[0_3px_10px_rgba(0,0,0,0.68)]'
        }`}
      >
        <div className="relative w-full h-full rounded-full overflow-hidden bg-[#15110d]">
          <img
            src={meta.src}
            alt={name}
            draggable={false}
            style={{
              objectPosition: meta.objectPosition,
              transform: `scale(${meta.scale ?? 1.08})`,
            }}
            className="w-full h-full object-cover"
          />
          {/* Subtle inner velvet vignette seating the portrait cleanly inside the brass ring */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 rounded-full shadow-[inset_0_0_8px_rgba(0,0,0,0.62)]"
          />
        </div>
      </div>

      {/* Breathing antique-gold active-turn jewel pip tucked cleanly onto the lower-right rim */}
      {active && (
        <span
          aria-label="当前回合"
          title="当前回合"
          className="absolute -bottom-[1px] -right-[1px] w-[9px] h-[9px] bg-[#edd289] border-[1.5px] border-[#1d1408] hud-turn-jewel"
        />
      )}
    </div>
  );
}
